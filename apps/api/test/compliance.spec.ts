import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { ComplianceService, REQUIRED_POLICIES } from '../src/compliance/compliance.service';
import { createTestApp, loginAs, sectionId, type TestApp } from './helpers';
import { createArticle } from './publishing-fixtures';

// The self-audit page and the nightly re-check, with the deposit checks on.
process.env.PUBLISH_GATE_SKIP_DEPOSITS = 'false';

let t: TestApp;
let jm: TestAgent;
const WEB = process.env.WEB_URL!;

beforeAll(async () => {
  t = await createTestApp();
  jm = (await loginAs(t, { roles: ['journal_manager'] })).agent;
});
afterAll(async () => {
  await t.close();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

// The public site (policy pages) and the public bucket (galleys), as the api
// fetches them.
function site({ policies = 200, galley = 200, down = [] as string[] } = {}) {
  const real = globalThis.fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith(`${WEB}/policies/`)) return new Response('ok', { status: down.some((d) => url.endsWith(`/${d}`)) ? 404 : policies });
      if (url.startsWith(String(process.env.PUBLIC_FILES_URL))) return new Response('%PDF-1.4', { status: galley, headers: { 'content-type': 'application/pdf' } });
      return real(input as RequestInfo, init);
    }),
  );
}

describe('/admin/compliance guard', () => {
  it('answers 403 to the Editor-in-Chief, a section editor, a reviewer and an author', async () => {
    for (const roles of [['editor_in_chief'], [{ role: 'section_editor' as const, section_id: await sectionId(t.db, 'molecular-biology-genetics') }], ['reviewer'], ['author']] as const) {
      const agent = (await loginAs(t, { roles: [...roles] })).agent;
      await agent.get('/admin/compliance').expect(403);
    }
  });
});

describe('/admin/compliance', () => {
  it('asserts every checkpoint live, with a reason for each', async () => {
    site();
    const res = await jm.get('/admin/compliance').expect(200);
    const check = (key: string) => res.body.checks.find((c: { key: string }) => c.key === key);
    for (const c of res.body.checks) {
      expect(['pass', 'fail', 'manual']).toContain(c.state);
      expect(c.reason.length).toBeGreaterThan(5);
    }
    // Placeholders are reported as failures, never hidden.
    expect(check('issn')).toMatchObject({ state: 'fail', source: 'HEC and DOAJ' });
    expect(check('issn').reason).toContain('0000-0000');
    expect(check('publisher').state).toBe('fail');
    expect(check('contact').state).toBe('fail');
    expect(check('funding').state).toBe('fail');
    // The test site is http, so HTTPS fails.
    expect(check('https')).toMatchObject({ state: 'fail' });
    expect(check('https').reason).toContain(WEB);
    // Every policy has its own page answering 200; the text is still a draft.
    expect(check('policy_routes')).toMatchObject({ state: 'pass', reason: `All ${REQUIRED_POLICIES.length} answer 200 at /policies/<slug>.` });
    expect(check('policies_approved').state).toBe('fail');
    expect(check('peer_review_type').state).toBe('pass');
    expect(check('in_house').reason).toMatch(/^\d{4}: \d+ of \d+ accepted/);
    for (const key of ['board_identity', 'board_listed', 'archive', 'preservation', 'articles_per_issue', 'on_schedule', 'two_reports', 'legal_owner', 'board_advisory_separate']) {
      expect(check(key), key).toBeDefined();
    }
    expect(check('legal_owner').state).toBe('manual');
    expect(res.body.summary.pass + res.body.summary.fail + res.body.summary.manual).toBe(res.body.checks.length);
  });

  it('names a policy page that does not answer 200', async () => {
    site({ down: ['fees'] });
    const res = await jm.get('/admin/compliance').expect(200);
    const routes = res.body.checks.find((c: { key: string }) => c.key === 'policy_routes');
    expect(routes).toMatchObject({ state: 'fail', reason: 'Not answering 200: /policies/fees.' });
  });

  it('flags an editorial user without an ORCID', async () => {
    site();
    const { user } = await loginAs(t, { roles: [{ role: 'section_editor', section_id: await sectionId(t.db, 'microbiology-infectious-diseases') }] });
    await t.db.query('UPDATE users SET orcid = NULL WHERE id = $1', [user.id]);
    const res = await jm.get('/admin/compliance').expect(200);
    const board = res.body.checks.find((c: { key: string }) => c.key === 'board_identity');
    expect(board.state).toBe('fail');
    expect(board.reason).toContain(`${user.given_name} ${user.family_name}`);
    await t.db.query('UPDATE users SET is_active = false WHERE id = $1', [user.id]);
  });

  it('lists deposit status per published article', async () => {
    site();
    const a = await createArticle(t.db, { doiPrefix: '10.5555' });
    await t.db.query(`INSERT INTO deposits (journal_id, article_id, target, status, doi_resolved_at) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 'crossref', 'succeeded', now())`, [a.id]);
    const res = await jm.get('/admin/compliance').expect(200);
    expect(res.body.articles.find((x: { id: string }) => x.id === a.id)).toMatchObject({ doi: a.doi, crossref: 'succeeded', doi_resolves: true, preservation: null, doaj: null });
  });
});

describe('nightly re-check', () => {
  it('opens one alert when a published article drifts from the publish gate, emails once, and resolves it when fixed', async () => {
    site();
    const svc = t.app.get(ComplianceService);
    const a = await createArticle(t.db, { doiPrefix: '10.5555' });
    t.mail.sent.length = 0;

    const first = await svc.nightly(t.jbi);
    expect(first.opened).toContain(`publish_gate_drift:${a.id}`);
    const { rows } = await t.db.query(`SELECT detail FROM compliance_alerts WHERE article_id = $1 AND resolved_at IS NULL`, [a.id]);
    expect(rows[0]!.detail).toContain('Crossref has not confirmed the DOI deposit.');
    const emails = t.mail.sent.filter((m) => m.text.includes(a.doi)).length;
    expect(emails).toBeGreaterThan(0);

    // A second night opens nothing new and sends nothing new about it.
    const second = await svc.nightly(t.jbi);
    expect(second.opened.filter((o) => o.endsWith(a.id))).toEqual([]);
    expect(t.mail.sent.filter((m) => m.text.includes(a.doi)).length).toBe(emails);

    await t.db.query(
      `INSERT INTO deposits (journal_id, article_id, target, status, confirmed_at) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 'crossref', 'succeeded', now());
       `,
      [a.id],
    );
    await t.db.query(`INSERT INTO deposits (journal_id, article_id, target, status, receipt_id) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 'preservation', 'succeeded', 'r-1')`, [a.id]);
    await svc.nightly(t.jbi);
    const open = await t.db.query(`SELECT 1 FROM compliance_alerts WHERE article_id = $1 AND resolved_at IS NULL`, [a.id]);
    expect(open.rowCount).toBe(0);
  });

  it('catches a galley that is no longer publicly reachable', async () => {
    site({ galley: 403 });
    const a = await createArticle(t.db, { doiPrefix: '10.5555' });
    await t.db.query(`INSERT INTO deposits (journal_id, article_id, target, status) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 'crossref', 'succeeded'), ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 'preservation', 'succeeded')`, [a.id]);
    await t.db.query(`UPDATE deposits SET receipt_id = 'r-2' WHERE article_id = $1 AND target = 'preservation'`, [a.id]);
    await t.app.get(ComplianceService).nightly(t.jbi);
    const { rows } = await t.db.query(`SELECT detail FROM compliance_alerts WHERE article_id = $1 AND kind = 'publish_gate_drift' AND resolved_at IS NULL`, [a.id]);
    expect(rows[0]!.detail).toContain('The galley PDF is not publicly reachable.');
  });

  it('alerts on no preservation receipt 14 days after publication, not before', async () => {
    site();
    const svc = t.app.get(ComplianceService);
    const a = await createArticle(t.db, { doiPrefix: '10.5555' });
    await svc.nightly(t.jbi, new Date(Date.now() + 5 * 86_400_000));
    let open = await t.db.query(`SELECT 1 FROM compliance_alerts WHERE article_id = $1 AND kind = 'preservation_missing' AND resolved_at IS NULL`, [a.id]);
    expect(open.rowCount).toBe(0);
    await svc.nightly(t.jbi, new Date(Date.now() + 20 * 86_400_000));
    open = await t.db.query(`SELECT 1 FROM compliance_alerts WHERE article_id = $1 AND kind = 'preservation_missing' AND resolved_at IS NULL`, [a.id]);
    expect(open.rowCount).toBe(1);
  });

  it('does not alert on DOAJ until the journal is accepted into DOAJ', async () => {
    site();
    const a = await createArticle(t.db, { doiPrefix: '10.5555' });
    await t.app.get(ComplianceService).nightly(t.jbi, new Date(Date.now() + 20 * 86_400_000));
    const open = await t.db.query(`SELECT 1 FROM compliance_alerts WHERE article_id = $1 AND kind = 'doaj_missing'`, [a.id]);
    expect(open.rowCount).toBe(0);
  });
});
