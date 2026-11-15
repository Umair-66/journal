// Removes the beta's test data (scripts/seed-beta.ts): every submission and
// user marked is_test, with everything that hangs off them — rounds, files
// (and their stored objects), reviews, decisions, production rounds,
// articles and their notices, deposits, alerts, the issues they leave
// empty, sessions, roles.
//
//   apps/api/node_modules/.bin/tsx scripts/wipe-beta.ts            # dry run: counts only
//   apps/api/node_modules/.bin/tsx scripts/wipe-beta.ts --confirm  # delete
//
// audit_events is append-only (CLAUDE.md) and is never touched. A test user
// who appears in the audit log as an actor cannot be deleted (foreign key);
// they are deactivated and stripped of personal data instead, so the log
// still reads "a removed test account". A test article that was given a DOI
// is refused: test DOIs must never have been deposited (DELIVERY_PLAN 6), and
// one that exists is for a person to look at, not a script.

import { parseArgs } from 'node:util';
import { loadRootEnvFile } from '../apps/api/src/config';
import { DeleteObjectsCommand, pg, S3Client } from '../apps/api/src/scripts/deps';


export async function wipeBeta(options: { databaseUrl: string; confirm: boolean; deleteFiles?: (keys: string[]) => Promise<void> }): Promise<Record<string, number>> {
  const values = { confirm: options.confirm };
  const db = new pg.Pool({ connectionString: options.databaseUrl });
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const subs = `(SELECT id FROM submissions WHERE is_test)`;
    const arts = `(SELECT id FROM articles WHERE submission_id IN ${subs})`;

    const deposited = await client.query<{ doi: string }>(
      `SELECT a.doi FROM articles a JOIN deposits d ON d.article_id = a.id
        WHERE a.submission_id IN ${subs} AND d.target = 'crossref' AND d.status IN ('submitted', 'succeeded')`,
    );
    if (deposited.rowCount) throw new Error(`Test articles were deposited with Crossref: ${deposited.rows.map((r) => r.doi).join(', ')}. Investigate before wiping.`);

    const files = await client.query<{ storage_key: string }>(`SELECT storage_key FROM submission_files WHERE submission_id IN ${subs}`);
    const counts: Record<string, number> = {};
    const del = async (label: string, sql: string) => {
      counts[label] = (await client.query(sql)).rowCount ?? 0;
    };
    // A test article's notices (corrections, retractions) have no
    // submission of their own: they go with the article, or they would stay
    // public. So do the issues the test articles were in, once empty.
    const notices = `(SELECT id FROM articles WHERE related_article_id IN ${arts} AND submission_id IS NULL)`;
    const issues = (await client.query<{ id: number }>(`SELECT DISTINCT issue_id AS id FROM articles WHERE id IN ${arts} AND issue_id IS NOT NULL`)).rows.map((r) => r.id);
    await del('compliance_alerts', `DELETE FROM compliance_alerts WHERE article_id IN ${arts} OR article_id IN ${notices}`);
    await del('deposits', `DELETE FROM deposits WHERE article_id IN ${arts} OR article_id IN ${notices}`);
    await del('notices', `DELETE FROM articles WHERE id IN ${notices}`);
    await client.query(`UPDATE articles SET related_article_id = NULL WHERE related_article_id IN ${arts}`);
    await del('articles', `DELETE FROM articles WHERE submission_id IN ${subs}`);
    await del('issue_alerts', `DELETE FROM issue_alerts WHERE issue_id = ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM articles a WHERE a.issue_id = issue_alerts.issue_id)`.replace('$1', `'{${issues.join(',')}}'`));
    await del('issues', `DELETE FROM issues WHERE id = ANY('{${issues.join(',')}}'::int[]) AND NOT EXISTS (SELECT 1 FROM articles a WHERE a.issue_id = issues.id)`);
    await del('production_rounds', `DELETE FROM production_rounds WHERE submission_id IN ${subs}`);
    await del('email_log', `DELETE FROM email_log WHERE submission_id IN ${subs} OR assignment_id IN (SELECT id FROM review_assignments WHERE submission_id IN ${subs})`);
    await del('review_reports', `DELETE FROM review_reports WHERE assignment_id IN (SELECT id FROM review_assignments WHERE submission_id IN ${subs})`);
    await del('review_assignments', `DELETE FROM review_assignments WHERE submission_id IN ${subs}`);
    await del('editorial_decisions', `DELETE FROM editorial_decisions WHERE submission_id IN ${subs}`);
    await del('submission_files', `DELETE FROM submission_files WHERE submission_id IN ${subs}`);
    await del('submission_rounds', `DELETE FROM submission_rounds WHERE submission_id IN ${subs}`);
    await del('contributors', `DELETE FROM contributors WHERE submission_id IN ${subs}`);
    await del('submissions', `DELETE FROM submissions WHERE is_test`);

    // Test users: whatever still points at them goes, then the users — or,
    // where the audit log names them, an anonymised, deactivated shell.
    const users = `(SELECT id FROM users WHERE is_test)`;
    await del('sessions', `DELETE FROM sessions WHERE user_id IN ${users}`);
    await del('user_tokens', `DELETE FROM user_tokens WHERE user_id IN ${users}`);
    await del('user_roles', `DELETE FROM user_roles WHERE user_id IN ${users}`);
    await client.query(`UPDATE contributors SET user_id = NULL WHERE user_id IN ${users}`);
    for (const [table, column] of [
      ['user_roles', 'granted_by'],
      ['review_assignments', 'assigned_by'],
      ['editorial_decisions', 'decided_by'],
      ['production_rounds', 'editor_signed_off_by'],
      ['submissions', 'handling_editor_id'],
      ['users', 'merged_into_id'],
    ] as const) {
      await client.query(`UPDATE ${table} SET ${column} = NULL WHERE ${column} IN ${users}`);
    }
    await del(
      'users (deleted)',
      `DELETE FROM users WHERE is_test AND NOT EXISTS (SELECT 1 FROM audit_events e WHERE e.actor_id = users.id)
         AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.submitter_id = users.id)
         AND NOT EXISTS (SELECT 1 FROM review_assignments r WHERE r.reviewer_id = users.id OR r.assigned_by = users.id)
         AND NOT EXISTS (SELECT 1 FROM editorial_decisions d WHERE d.decided_by = users.id)
         AND NOT EXISTS (SELECT 1 FROM submission_files f WHERE f.uploaded_by = users.id)
         AND NOT EXISTS (SELECT 1 FROM production_rounds p WHERE p.uploaded_by = users.id)`,
    );
    await del(
      'users (anonymised; named in the audit log)',
      `UPDATE users SET email = 'removed-' || id || '@beta-test.invalid', given_name = 'Removed', family_name = 'test account',
              affiliation = NULL, orcid = NULL, degrees = NULL, reviewing_interests = NULL, password_hash = NULL,
              is_active = false, board_listed_at = NULL
        WHERE is_test`,
    );


    counts['stored files'] = files.rowCount ?? 0;
    if (!values.confirm) {
      await client.query('ROLLBACK');
      return counts;
    }
    await client.query('COMMIT');

    if (files.rowCount && options.deleteFiles) await options.deleteFiles(files.rows.map((f) => f.storage_key));
    return counts;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await db.end();
  }
}

async function deleteStoredFiles(storageKeys: string[]): Promise<void> {
  const s3 = new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! },
  });
  const keys = storageKeys.map((k) => ({ Key: k }));
  for (let i = 0; i < keys.length; i += 1000) {
    await s3.send(new DeleteObjectsCommand({ Bucket: process.env.S3_BUCKET_PRIVATE, Delete: { Objects: keys.slice(i, i + 1000) } }));
  }
  console.log(`  deleted ${keys.length} stored file(s) from ${process.env.S3_BUCKET_PRIVATE}`);
}

async function main(): Promise<void> {
  loadRootEnvFile();
  const { values } = parseArgs({ options: { confirm: { type: 'boolean', default: false } } });
  const counts = await wipeBeta({ databaseUrl: process.env.DATABASE_URL ?? '', confirm: values.confirm, deleteFiles: deleteStoredFiles });
  console.log(values.confirm ? 'wiped:' : 'dry run (nothing changed; pass --confirm to delete):');
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k}: ${v}`);
}

if (typeof require !== 'undefined' && require.main === module) main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
