import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scanCode, scanDatabase, scanEnv, scanText } from '../../../scripts/preflight';
import { seedBeta, TEST_DOMAIN } from '../../../scripts/seed-beta';
import { wipeBeta } from '../../../scripts/wipe-beta';
import { createTestApp, type TestApp } from './helpers';

// Phase 6–7 preparation: the beta seed and wipe scripts, run against the test
// api and database; and the cutover preflight.

let t: TestApp;
let apiUrl: string;
const DATABASE_URL = process.env.DATABASE_URL!;
const PASSWORD = 'beta seed passphrase';

beforeAll(async () => {
  t = await createTestApp();
  apiUrl = (await t.app.getUrl()).replace('[::1]', '127.0.0.1');
});
afterAll(async () => {
  await t.close();
});

describe('seed-beta and wipe-beta', () => {
  it('refuses to seed the production site', async () => {
    await expect(seedBeta({ databaseUrl: DATABASE_URL, apiUrl, webUrl: 'https://agriome.org', password: PASSWORD })).rejects.toThrow(/production site/);
  });

  it('seeds 8 board users, 20 reviewers and 5 manuscripts through the api, all marked as test; the wipe removes exactly them', { timeout: 120_000 }, async () => {
    const before = await t.db.query<{ users: number; subs: number }>(`SELECT (SELECT count(*)::int FROM users) AS users, (SELECT count(*)::int FROM submissions) AS subs`);

    const seeded = await seedBeta({ databaseUrl: DATABASE_URL, apiUrl, webUrl: 'http://localhost:3000', password: PASSWORD });
    expect(seeded.board).toHaveLength(8);
    expect(seeded.reviewers).toHaveLength(20);
    expect(seeded.manuscripts).toHaveLength(5);
    for (const ref of seeded.manuscripts) expect(ref).toMatch(/^JBI-\d{4}-\d{4,}$/);
    for (const email of [...seeded.board, ...seeded.reviewers, ...seeded.authors]) expect(email.endsWith(`@${TEST_DOMAIN}`)).toBe(true);

    const { rows: subs } = await t.db.query<{ title: string; stage: string; is_test: boolean; scrubbed: boolean }>(
      `SELECT s.title, s.stage, s.is_test,
              bool_and(f.metadata_scrubbed_at IS NOT NULL) FILTER (WHERE f.kind = 'manuscript_anonymised') AS scrubbed
         FROM submissions s JOIN submission_files f ON f.submission_id = s.id
        WHERE s.reference = ANY($1) GROUP BY s.id`,
      [seeded.manuscripts],
    );
    expect(subs).toHaveLength(5);
    for (const s of subs) {
      expect(s).toMatchObject({ stage: 'submitted', is_test: true, scrubbed: true });
      expect(s.title.startsWith('[TEST]')).toBe(true);
    }
    const { rows: board } = await t.db.query<{ role: string; n: number }>(
      `SELECT r.role, count(*)::int AS n FROM users u JOIN user_roles r ON r.user_id = u.id WHERE u.email = ANY($1) GROUP BY r.role ORDER BY r.role`,
      [seeded.board],
    );
    expect(board).toEqual([
      { role: 'editor_in_chief', n: 1 },
      { role: 'section_editor', n: 7 },
    ]);

    // Dry run: counts, changes nothing.
    const dry = await wipeBeta({ databaseUrl: DATABASE_URL, confirm: false });
    expect(dry.submissions).toBeGreaterThanOrEqual(5);
    expect((await t.db.query(`SELECT 1 FROM submissions WHERE is_test`)).rowCount).toBeGreaterThanOrEqual(5);

    const deleted: string[] = [];
    await wipeBeta({ databaseUrl: DATABASE_URL, confirm: true, deleteFiles: async (keys) => void deleted.push(...keys) });
    expect(deleted.length).toBeGreaterThanOrEqual(10); // a manuscript and a title page each
    expect((await t.db.query(`SELECT 1 FROM submissions WHERE is_test`)).rowCount).toBe(0);
    // Test users are gone, or — where the append-only audit log names them —
    // anonymised and deactivated.
    const left = await t.db.query<{ email: string; is_active: boolean; given_name: string }>(`SELECT email, is_active, given_name FROM users WHERE is_test`);
    for (const u of left.rows) expect(u).toMatchObject({ is_active: false, given_name: 'Removed' });
    const after = await t.db.query<{ users: number; subs: number }>(`SELECT (SELECT count(*)::int FROM users WHERE NOT is_test) AS users, (SELECT count(*)::int FROM submissions) AS subs`);
    expect(after.rows[0]!.subs).toBe(before.rows[0]!.subs);
    expect(after.rows[0]!.users).toBeGreaterThanOrEqual(before.rows[0]!.users - 0);
    // The audit log was not touched (it cannot be).
    expect((await t.db.query(`SELECT 1 FROM audit_events WHERE action = 'submission.submitted'`)).rowCount).toBeGreaterThan(0);
  });
});

describe('wipe-beta and published test articles', () => {
  // Regression (the manual walk-through, 2026-11-15): a test article's
  // retraction notice has no submission of its own, so the wipe left it
  // public, and left the issue it was in, empty, in the archive.
  it('removes a test article’s notices and the issue it leaves empty', async () => {
    const { createArticle, createIssue } = await import('./publishing-fixtures');
    const issue = await createIssue(t.db, { status: 'published' });
    const a = await createArticle(t.db, { issueId: issue.id });
    await t.db.query('UPDATE submissions SET is_test = true WHERE id = $1', [a.submissionId]);
    const { rows } = await t.db.query<{ id: string }>(
      `INSERT INTO articles (journal_id, kind, related_article_id, title, notice_text, doi, slug, published_at)
       VALUES ($1, 'retraction', $2, 'Retraction: test', 'Retracted.', $3, $4, now()) RETURNING id`,
      [t.jbi, a.id, `${a.doi}.r`, `${a.slug}.r`],
    );
    const counts = await wipeBeta({ databaseUrl: DATABASE_URL, confirm: true, deleteFiles: async () => undefined });
    expect(counts.notices).toBeGreaterThanOrEqual(1);
    expect((await t.db.query('SELECT 1 FROM articles WHERE id = ANY($1::uuid[])', [[a.id, rows[0]!.id]])).rowCount).toBe(0);
    expect((await t.db.query('SELECT 1 FROM issues WHERE id = $1', [issue.id])).rowCount).toBe(0);
    await t.http().get(`/public/articles/${a.slug}.r`).expect(404);
  });
});

describe('preflight', () => {
  it('finds each placeholder, and honours a preflight-allow line', () => {
    expect(scanText("const issn = '0000-0000';\nconst prefix = '10.XXXXX';\n[Publisher name], [Street address]", 'x.ts').map((f) => `${f.location} ${f.placeholder}`)).toEqual([
      'x.ts:1 0000-0000',
      'x.ts:2 10.XXXXX',
      'x.ts:3 [Publisher',
      'x.ts:3 [Street',
    ]);
    expect(scanText("default('10.XXXXX') // preflight-allow: default", 'x.ts')).toEqual([]);
  });

  it('finds none in the site source: every remaining one is marked as logic, not content', () => {
    expect(scanCode()).toEqual([]);
  });

  it('finds the placeholder DOI prefix in the environment', () => {
    expect(scanEnv({ DOI_PREFIX: '10.XXXXX', OTHER: 'fine' })).toEqual([{ where: 'env', location: 'DOI_PREFIX', placeholder: '10.XXXXX' }]);
  });

  it('finds the seeded placeholders in the database', async () => {
    const found = (await scanDatabase(DATABASE_URL)).map((f) => `${f.location} ${f.placeholder}`);
    expect(found).toEqual(expect.arrayContaining(['journal_settings:issn_online 0000-0000', 'journal_settings:publisher_name [Publisher', 'journal_settings:publisher_street [Street']));
  });

  it('finds JBI still on its placeholder domain (migration 020) until the real one is primary', async () => {
    const found = (await scanDatabase(DATABASE_URL)).map((f) => `${f.location} ${f.placeholder}`);
    expect(found).toContain('journals.primary_domain:jbi jbi.example');
  });
});
