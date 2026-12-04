import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GLOBAL_TABLES, TENANT_TABLES } from '../src/tenancy/tables';
import { ProvisionService } from '../src/platform/provision.service';
import { createTestApp, createUser, login, loginAs, PASSWORD, uniqueEmail, type TestApp } from './helpers';
import { createArticle } from './publishing-fixtures';

// Phase 9: one installation, many journals. A journal's data is reachable
// only on that journal; a person's roles are the roles they hold there.

let t: TestApp;
let other: { id: string; slug: string; domain: string };

async function newJournal(name = 'Journal of Tenancy Tests') {
  const slug = `tt-${randomBytes(3).toString('hex')}`;
  const { journal } = await t.app.get(ProvisionService).create(
    { name, slug, short_code: `T${randomBytes(2).toString('hex').toUpperCase()}`.replace(/[^A-Z0-9]/g, 'X'), plan: 'starter', owner: { email: uniqueEmail('owner'), given_name: 'Owner', family_name: 'Tenancy' } },
    { userId: null, via: 'platform' },
  );
  return { id: journal.id, slug: journal.slug, domain: journal.primary_domain };
}

beforeAll(async () => {
  t = await createTestApp();
  other = await newJournal();
});
afterAll(() => t.close());

describe('the schema', () => {
  it('puts journal_id, indexed, on every table but the global ones', async () => {
    const { rows } = await t.db.query<{ table_name: string; has: boolean; nullable: boolean; indexed: boolean }>(
      `SELECT t.table_name,
              c.column_name IS NOT NULL AS has, coalesce(c.is_nullable = 'YES', false) AS nullable,
              EXISTS (SELECT 1 FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
                       WHERE i.indrelid = t.table_name::regclass AND a.attname = 'journal_id') AS indexed
         FROM information_schema.tables t
         LEFT JOIN information_schema.columns c ON c.table_name = t.table_name AND c.column_name = 'journal_id' AND c.table_schema = 'public'
        WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'`,
    );
    const tenant = rows.filter((r) => r.has).map((r) => r.table_name).sort();
    const global = rows.filter((r) => !r.has).map((r) => r.table_name).sort();
    expect(tenant).toEqual([...TENANT_TABLES].sort());
    expect(global).toEqual([...GLOBAL_TABLES].sort());
    for (const r of rows.filter((x) => x.has)) expect(r.indexed, r.table_name).toBe(true);
    // Nullable only where the check allows it: a platform admin's role, and a
    // sign-in or platform action with no journal.
    expect(rows.filter((r) => r.has && r.nullable).map((r) => r.table_name).sort()).toEqual(['audit_events', 'user_roles']);
  });

  it('seeds JBI as the first journal, active, on jbi.example', async () => {
    const jbi = await t.db.one<{ slug: string; short_code: string; primary_domain: string; status: string; name: string }>(
      `SELECT slug, short_code, primary_domain, status, name FROM journals WHERE id = $1`,
      [t.jbi],
    );
    expect(jbi).toEqual({ slug: 'jbi', short_code: 'JBI', primary_domain: 'jbi.example', status: 'active', name: 'Journal of Bioscience Integration' });
  });

  it('refuses a row that points into another journal (composite foreign keys)', async () => {
    const author = await createUser(t.db);
    const jbiSection = (await t.db.one<{ id: number }>('SELECT min(id) AS id FROM sections WHERE journal_id = $1', [t.jbi]))!.id;
    await expect(
      t.db.query(
        `INSERT INTO submissions (journal_id, section_id, article_type, title, abstract, submitter_id) VALUES ($1, $2, 'research_article', 'x', 'y', $3)`,
        [other.id, jbiSection, author.id],
      ),
    ).rejects.toThrow(/same_journal/);
  });

  it('refuses a row with no journal: no default to fall back on', async () => {
    await expect(t.db.query(`INSERT INTO announcements (title, body_markdown) VALUES ('x', 'y')`)).rejects.toThrow(/journal_id/);
  });

  it('keeps a domain on one journal only', async () => {
    await expect(t.db.query('UPDATE journals SET extra_domains = ARRAY[$2] WHERE id = $1', [other.id, 'jbi.example'])).rejects.toThrow(/another journal/);
  });

  it('keeps audit_events append-only, journal column included', async () => {
    await expect(t.db.query('UPDATE audit_events SET journal_id = $1 WHERE id = (SELECT max(id) FROM audit_events)', [other.id])).rejects.toThrow(/append-only/);
  });
});

describe('tenant resolution by Host', () => {
  it('serves a journal on its own domain', async () => {
    const res = await t.http().get('/public/journal').set('Host', 'jbi.example').expect(200);
    expect(res.body).toMatchObject({ slug: 'jbi', status: 'active' });
    const b = await t.http().get('/public/journal').set('Host', other.domain).expect(200);
    expect(b.body.slug).toBe(other.slug);
  });

  // Every route but the health checks, which hosting platforms ask on names
  // of their own (src/health/health.controller.spec.ts).
  it('answers 404 on an unknown host, on every route', async () => {
    for (const path of ['/public/site', '/auth/me', '/oai?verb=Identify', '/platform/public/plans']) {
      const res = await t.http().get(path).set('Host', 'unknown-journal.example');
      expect(res.status, path).toBe(404);
      expect(res.body.code).toBe('unknown_journal');
    }
  });

  it('on a platform host, takes the journal from X-Journal or ?journal=, else DEFAULT_JOURNAL', async () => {
    expect((await t.http().get('/public/journal').expect(200)).body.slug).toBe('jbi');
    expect((await t.http().get('/public/journal').set('x-journal', other.slug).expect(200)).body.slug).toBe(other.slug);
    expect((await t.http().get(`/public/journal?journal=${other.slug}`).expect(200)).body.slug).toBe(other.slug);
    expect((await t.http().get('/public/journal').set('x-journal', 'no-such-journal')).status).toBe(404);
  });

  it('ignores X-Journal on a journal’s own domain', async () => {
    const res = await t.http().get('/public/journal').set('Host', 'jbi.example').set('x-journal', other.slug).expect(200);
    expect(res.body.slug).toBe('jbi');
  });
});

describe('isolation between journals', () => {
  it('shows one journal’s published articles on that journal only: page, issues, search, OAI', async () => {
    const a = await createArticle(t.db, { title: `Tenancy isolation ${randomBytes(3).toString('hex')}` });
    await t.http().get(`/public/articles/${a.slug}`).expect(200);
    await t.http().get(`/public/articles/${a.slug}`).set('x-journal', other.slug).expect(404);
    expect((await t.http().get('/public/issues').set('x-journal', other.slug).expect(200)).body).toEqual([]);
    expect((await t.http().get('/public/search?q=isolation').set('x-journal', other.slug).expect(200)).body).toEqual([]);
    const oai = await t.http().get(`/oai?verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:jbi.example:${a.slug}`).set('x-journal', other.slug).expect(200);
    expect(oai.text).toContain('idDoesNotExist');
    const own = await t.http().get(`/oai?verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:jbi.example:${a.slug}`).expect(200);
    expect(own.text).toContain(`<identifier>oai:jbi.example:${a.slug}</identifier>`);
  });

  it('runs a separate OAI repository per journal, named for its domain', async () => {
    const res = await t.http().get('/oai?verb=Identify').set('x-journal', other.slug).expect(200);
    expect(res.text).toContain('<repositoryName>Journal of Tenancy Tests</repositoryName>');
    expect(res.text).toContain(`<repositoryIdentifier>${other.domain}</repositoryIdentifier>`);
    expect((await t.http().get('/oai?verb=ListSets').set('x-journal', other.slug).expect(200)).text).not.toContain('molecular-biology-genetics');
  });

  it('gives a person the roles they hold on the journal asked, and no others', async () => {
    const { user, agent } = await loginAs(t, { roles: ['editor_in_chief'] });
    const here = await agent.get('/auth/me').expect(200);
    expect(here.body.roles.map((r: { role: string }) => r.role)).toEqual(['editor_in_chief']);
    expect(here.body.journal).toEqual({ slug: 'jbi', name: 'Journal of Bioscience Integration' });
    const there = await agent.get('/auth/me').set('x-journal', other.slug).expect(200);
    expect(there.body.roles).toEqual([]);
    expect(there.body.journal.slug).toBe(other.slug);
    // An editor of JBI is nobody's editor on the other journal.
    await agent.get('/editorial/queue').set('x-journal', other.slug).expect(403);
    await agent.get('/admin/users').set('x-journal', other.slug).expect(403);
    expect(user.id).toBeTruthy();
  });

  it('holds roles on two journals for one account', async () => {
    const user = await createUser(t.db, { roles: ['author'] });
    await t.db.query(`INSERT INTO user_roles (journal_id, user_id, role) VALUES ($1, $2, 'reviewer')`, [other.id, user.id]);
    const agent = await login(t, user);
    expect((await agent.get('/auth/me').expect(200)).body.roles.map((r: { role: string }) => r.role)).toEqual(['author']);
    expect((await agent.get('/auth/me').set('x-journal', other.slug).expect(200)).body.roles.map((r: { role: string }) => r.role)).toEqual(['reviewer']);
    // Reviewer routes on JBI: not a reviewer there.
    await agent.get('/reviewer/assignments').expect(403);
    await agent.get('/reviewer/assignments').set('x-journal', other.slug).expect(200);
  });

  it('does not find one journal’s submission from another, even with every admin role there', async () => {
    const a = await createArticle(t.db);
    const owner = await createUser(t.db, { roles: ['journal_manager', 'site_admin'], journal: other.slug, mfa: true });
    const agent = await login(t, owner);
    await agent.get(`/admin/submissions/${a.submissionId}`).set('x-journal', other.slug).expect(404);
    await agent.post(`/admin/submissions/${a.submissionId}/freeze`).set('x-journal', other.slug).send({ justification: 'Testing tenancy isolation.' }).expect(404);
    expect((await agent.get('/admin/submissions').set('x-journal', other.slug).expect(200)).body).toEqual([]);
    expect((await agent.get('/admin/audit').set('x-journal', other.slug).expect(200)).body.every((e: { subject_id: string }) => e.subject_id !== a.submissionId)).toBe(true);
    // The same admin is nobody on JBI.
    await agent.get(`/admin/submissions/${a.submissionId}`).expect(403);
  });

  it('lists a journal’s own people only in its admin', async () => {
    const owner = await createUser(t.db, { roles: ['journal_manager'], journal: other.slug, mfa: true });
    const agent = await login(t, owner);
    const jbiAuthor = await createUser(t.db, { roles: ['author'] });
    const listed = (await agent.get(`/admin/users?q=${encodeURIComponent(jbiAuthor.email)}`).set('x-journal', other.slug).expect(200)).body;
    expect(listed).toEqual([]);
    await agent.get(`/admin/users/${jbiAuthor.id}`).set('x-journal', other.slug).expect(404);
    await agent.post(`/admin/users/${jbiAuthor.id}/suspend`).set('x-journal', other.slug).send({ justification: 'Testing tenancy isolation.' }).expect(404);
  });

  it('refuses to change an account another journal shares, from one journal’s admin (409)', async () => {
    const shared = await createUser(t.db, { roles: ['author'] });
    await t.db.query(`INSERT INTO user_roles (journal_id, user_id, role) VALUES ($1, $2, 'author')`, [other.id, shared.id]);
    const { agent } = await loginAs(t, { roles: ['journal_manager'] });
    const res = await agent.post(`/admin/users/${shared.id}/suspend`).send({ justification: 'Testing a shared account.' }).expect(409);
    expect(res.body.code).toBe('shared_account');
    // Roles on this journal are still this journal's to change.
    await agent.post(`/admin/users/${shared.id}/roles`).send({ role: 'reviewer', section_id: null, justification: 'Testing a shared account.' }).expect(204);
    expect((await agent.get(`/admin/users/${shared.id}`).expect(200)).body.shared_account).toBe(true);
  });

  it('adds an existing platform account to a journal instead of refusing it', async () => {
    const person = await createUser(t.db, { roles: ['author'] });
    const owner = await createUser(t.db, { roles: ['journal_manager'], journal: other.slug, mfa: true });
    const agent = await login(t, owner);
    const res = await agent
      .post('/admin/users')
      .set('x-journal', other.slug)
      .send({ email: person.email, given_name: 'Ignored', family_name: 'Ignored', affiliation: 'X', country: 'PK', orcid: person.orcid, roles: [{ role: 'reviewer', section_id: null }], justification: 'Adding a reviewer from JBI.' })
      .expect(201);
    expect(res.body).toEqual({ id: person.id, existing_account: true });
    // A different person behind the same email is refused.
    await agent
      .post('/admin/users')
      .set('x-journal', other.slug)
      .send({ email: person.email, given_name: 'X', family_name: 'Y', affiliation: 'X', country: 'PK', orcid: '0000-0002-1825-0097', roles: [{ role: 'reviewer', section_id: null }], justification: 'Adding a reviewer from JBI.' })
      .expect(409);
  });

  it('lets a section of one journal take no submission of another', async () => {
    const { agent } = await loginAs(t, { roles: ['author'], journal: other.slug });
    const jbiSection = (await t.db.one<{ id: number }>('SELECT min(id) AS id FROM sections WHERE journal_id = $1', [t.jbi]))!.id;
    await t.db.query(`UPDATE journal_settings SET value = 'true' WHERE journal_id = $1 AND key = 'submissions_open'`, [other.id]);
    await agent.post('/submissions').set('x-journal', other.slug).send({ section_id: jbiSection, article_type: 'research_article', subtopic: null }).expect(400);
  });
});

describe('a suspended journal', () => {
  it('shows a suspended page to readers, refuses the workflow, keeps the data, and comes back', async () => {
    const j = await newJournal('Journal Soon Suspended');
    const editor = await createUser(t.db, { roles: ['journal_manager'], journal: j.slug, mfa: true });
    const agent = await login(t, editor);
    await agent.get('/admin/users').set('x-journal', j.slug).expect(200);
    const rowsBefore = await t.db.one<{ n: number }>('SELECT count(*)::int AS n FROM site_pages WHERE journal_id = $1', [j.id]);

    await t.db.query(`UPDATE journals SET status = 'suspended', suspended_reason = 'manual', suspended_at = now() WHERE id = $1`, [j.id]);
    const site = await t.http().get('/public/site').set('x-journal', j.slug).expect(403);
    expect(site.body.code).toBe('journal_suspended');
    expect((await t.http().get('/public/journal').set('x-journal', j.slug).expect(200)).body.status).toBe('suspended');
    const work = await agent.get('/admin/users').set('x-journal', j.slug).expect(403);
    expect(work.body.code).toBe('journal_suspended');
    // Signing in, and the owner's billing page, still answer.
    await t.http().post('/auth/login').set('x-journal', j.slug).send({ email: editor.email, password: PASSWORD }).expect(200);
    await agent.get('/admin/billing').set('x-journal', j.slug).expect(200);
    expect((await t.db.one<{ n: number }>('SELECT count(*)::int AS n FROM site_pages WHERE journal_id = $1', [j.id]))!.n).toBe(rowsBefore!.n);

    await t.db.query(`UPDATE journals SET status = 'active', suspended_reason = NULL, suspended_at = NULL WHERE id = $1`, [j.id]);
    await t.http().get('/public/site').set('x-journal', j.slug).expect(200);
    await agent.get('/admin/users').set('x-journal', j.slug).expect(200);
  });
});

describe('each journal’s own identity', () => {
  it('sends a journal’s mail under its name, and logs it against the journal', async () => {
    const owner = (await t.db.one<{ email: string }>('SELECT u.email FROM journals j JOIN users u ON u.id = j.owner_user_id WHERE j.id = $1', [other.id]))!;
    const welcome = t.mail.to(owner.email).at(-1)!;
    expect(welcome.subject).toBe('Journal of Tenancy Tests is ready to set up');
    expect(welcome.raw).toMatch(/^From: "?Journal of Tenancy Tests"? <noreply@jbi\.example>/m);
    expect(welcome.text).toContain(`journal=${other.slug}`);
    const logged = await t.db.one<{ journal_id: string }>(`SELECT journal_id FROM email_log WHERE to_email = $1 ORDER BY created_at DESC LIMIT 1`, [owner.email]);
    expect(logged!.journal_id).toBe(other.id);
  });

  it('takes a sender address only at one of the journal’s own domains', async () => {
    const { agent } = await loginAs(t, { roles: ['journal_manager'] });
    await agent.put('/admin/config/settings/mail_from').send({ value: 'editor@elsewhere.example', justification: 'Testing the sender.' }).expect(400);
    await agent.put('/admin/config/settings/mail_from').send({ value: 'editor@jbi.example', justification: 'Testing the sender.' }).expect(204);
    await agent.put('/admin/config/settings/mail_from').send({ value: '', justification: 'Back to the platform default.' }).expect(204);
  });

  it('gives each journal its own DOI prefix setting, and refuses a malformed one', async () => {
    const { agent } = await loginAs(t, { roles: ['journal_manager'] });
    await agent.put('/admin/config/settings/doi_prefix').send({ value: '10.x', justification: 'Testing the prefix.' }).expect(400);
  });

  it('starts a new journal with placeholders, closed submissions, draft pages and no sections', async () => {
    const fresh = await newJournal('Journal Fresh From Provisioning');
    const settings = Object.fromEntries(
      (await t.db.query<{ key: string; value: unknown }>('SELECT key, value FROM journal_settings WHERE journal_id = $1', [fresh.id])).rows.map((r) => [r.key, r.value]),
    );
    expect(settings).toMatchObject({ issn_online: '0000-0000', publisher_name: '[Publisher name]', submissions_open: false, review_model: 'double_blind' }); // preflight-allow: asserts the placeholders
    expect((await t.db.one<{ n: number }>('SELECT count(*)::int AS n FROM sections WHERE journal_id = $1', [fresh.id]))!.n).toBe(0);
    const types = await t.db.one<{ n: number }>('SELECT count(*)::int AS n FROM article_type_settings WHERE journal_id = $1', [fresh.id]);
    expect(types!.n).toBe(10);
    const pages = await t.db.query<{ body_markdown: string }>('SELECT body_markdown FROM site_pages WHERE journal_id = $1', [fresh.id]);
    expect(pages.rows.length).toBeGreaterThan(10);
    expect(pages.rows.every((p) => p.body_markdown.startsWith('[DRAFT'))).toBe(true);
    expect(pages.rows.some((p) => p.body_markdown.includes('Bioscience'))).toBe(false);
  });
});
