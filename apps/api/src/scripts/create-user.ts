// Creates (or grants roles to) a user from the command line. This is how the
// first Journal Manager comes to exist; after that, roles are granted in the
// app (POST /admin/users/:id/roles).
//
//   pnpm --filter @jbi/api user:create --email jm@example.org \
//     --password 'a long passphrase' --given Uzair --family Example \
//     --orcid 0000-0002-1825-0097 --affiliation 'JBI' --country PK \
//     --role journal_manager [--role section_editor --section agricultural-plant-sciences]
//     [--journal jbi]
//
// Roles are held on one journal (Phase 9): --journal names it by slug, else
// DEFAULT_JOURNAL, else jbi. platform_admin is held on no journal:
//
//   pnpm --filter @jbi/api user:create --email owner@example.org … --role platform_admin
//
// An existing user's password is changed only with --reset-password (every
// session of theirs is then signed out, and the change is audited):
//
//   pnpm --filter @jbi/api user:create --email owner@example.org --password '<new>' --reset-password
import { parseArgs } from 'node:util';
import pg from 'pg';
import { orcidSchema, PASSWORD_MIN_LENGTH, roleNameSchema } from '@jbi/shared';
import { hashPassword } from '../auth/crypto';
import { loadRootEnvFile } from '../config';

async function main(): Promise<void> {
  loadRootEnvFile();
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      password: { type: 'string' },
      given: { type: 'string' },
      family: { type: 'string' },
      orcid: { type: 'string' },
      affiliation: { type: 'string', default: '' },
      country: { type: 'string', default: 'PK' },
      role: { type: 'string', multiple: true, default: [] },
      section: { type: 'string' },
      interests: { type: 'string' },
      journal: { type: 'string' },
      'reset-password': { type: 'boolean', default: false },
    },
  });

  const email = values.email?.toLowerCase();
  if (!email) throw new Error('--email is required');
  const roles = values.role.map((r) => roleNameSchema.parse(r));

  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    let user = (await client.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])).rows[0];

    if (!user) {
      if (!values.password || values.password.length < PASSWORD_MIN_LENGTH) {
        throw new Error(`--password of at least ${PASSWORD_MIN_LENGTH} characters is required for a new user`);
      }
      if (!values.given || !values.family || !values.orcid) {
        throw new Error('--given, --family and --orcid are required for a new user');
      }
      user = (
        await client.query<{ id: string }>(
          `INSERT INTO users (email, password_hash, given_name, family_name, affiliation, country,
                              orcid, reviewing_interests, email_verified_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now()) RETURNING id`,
          [
            email,
            await hashPassword(values.password),
            values.given,
            values.family,
            values.affiliation || null,
            values.country.toUpperCase(),
            orcidSchema.parse(values.orcid),
            values.interests ? values.interests.split(',').map((s) => s.trim()) : null,
          ],
        )
      ).rows[0]!;
      console.log(`created ${email} (${user.id})`);
    } else if (values['reset-password']) {
      if (!values.password || values.password.length < PASSWORD_MIN_LENGTH) {
        throw new Error(`--password of at least ${PASSWORD_MIN_LENGTH} characters is required with --reset-password`);
      }
      await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [user.id, await hashPassword(values.password)]);
      const revoked = await client.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [user.id]);
      await client.query(
        `INSERT INTO audit_events (journal_id, actor_id, action, subject_type, subject_id, payload)
         VALUES (NULL, NULL, 'auth.password_reset', 'user', $1, $2)`,
        [user.id, JSON.stringify({ via: 'cli', sessions_revoked: revoked.rowCount })],
      );
      console.log(`password reset for ${email}; ${revoked.rowCount} session(s) signed out`);
    } else if (values.password) {
      console.log(`${email} already exists: password left unchanged (add --reset-password to change it)`);
    }

    const slug = values.journal ?? (process.env.DEFAULT_JOURNAL || 'jbi');
    const journal = (await client.query<{ id: string }>('SELECT id FROM journals WHERE slug = $1', [slug])).rows[0];
    if (!journal && roles.some((r) => r !== 'platform_admin')) throw new Error(`No journal with slug "${slug}"`);

    let sectionId: number | null = null;
    if (values.section) {
      const row = (
        await client.query<{ id: number }>('SELECT id FROM sections WHERE slug = $1 AND journal_id = $2', [values.section, journal?.id ?? null])
      ).rows[0];
      if (!row) throw new Error(`No section with slug "${values.section}"`);
      sectionId = row.id;
    }

    for (const role of roles) {
      const scope = role === 'section_editor' ? sectionId : null;
      if (role === 'section_editor' && scope === null) throw new Error('section_editor needs --section <slug>');
      const journalId = role === 'platform_admin' ? null : journal!.id;
      const result = await client.query(
        'INSERT INTO user_roles (journal_id, user_id, role, section_id) VALUES ($4, $1, $2, $3) ON CONFLICT DO NOTHING',
        [user.id, role, scope, journalId],
      );
      if (result.rowCount) {
        await client.query(
          `INSERT INTO audit_events (journal_id, actor_id, action, subject_type, subject_id, payload)
           VALUES ($3, NULL, $4, 'user', $1, $2)`,
          [user.id, JSON.stringify({ role, section_id: scope, via: 'cli' }), journalId, journalId ? 'role.granted' : 'platform.role_granted'],
        );
        console.log(`granted ${role}${scope ? ` (section ${values.section})` : ''}${journalId ? ` on ${slug}` : ''}`);
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
