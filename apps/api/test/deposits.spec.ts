import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { DepositsService, MAX_ATTEMPTS } from '../src/deposits/deposits.service';
import { createTestApp, login, loginAs, sectionId, type TestApp } from './helpers';
import { createArticle, createIssue } from './publishing-fixtures';

// Deposits against the mock Crossref and preservation clients (never a real
// service), with the publish gate's deposit checks switched on.
process.env.PUBLISH_GATE_SKIP_DEPOSITS = 'false';

let t: TestApp;
let jm: TestAgent;
let eic: TestAgent;
const WHY = 'Scheduled by the Editor-in-Chief.';
const WEB = process.env.WEB_URL!;

beforeAll(async () => {
  t = await createTestApp();
  jm = (await loginAs(t, { roles: ['journal_manager'] })).agent;
  eic = (await loginAs(t, { roles: ['editor_in_chief'] })).agent;
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => {
  t.crossref.reset();
  t.preservation.reset();
  services({ doi: 'resolves' });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

// The two outside URLs the api fetches: the public galley (publish gate) and
// doi.org (resolution check). Everything else is the real network stack.
function services({ doi }: { doi: 'resolves' | 'unregistered' }) {
  const real = globalThis.fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith(String(process.env.PUBLIC_FILES_URL))) return new Response('%PDF-1.4', { headers: { 'content-type': 'application/pdf' } });
      if (url.startsWith('https://doi.org/')) {
        if (doi === 'unregistered') return new Response('DOI not found', { status: 404 });
        const suffix = url.slice('https://doi.org/'.length).split('/').slice(1).join('/').toLowerCase();
        return new Response(null, { status: 302, headers: { location: `${WEB}/articles/${suffix}` } });
      }
      return real(input as RequestInfo, init);
    }),
  );
}

async function scheduled(options: Parameters<typeof createArticle>[1] = {}) {
  const issue = await createIssue(t.db);
  const a = await createArticle(t.db, { published: false, doiPrefix: '10.5555', issueId: issue.id, issue: { volume: issue.volume, number: issue.number }, ...options });
  return { ...a, issue };
}

const deposits = (id: string) => `/production/articles/${id}/deposits`;

describe('deposit guards', () => {
  it('answers 403 to an author, a reviewer, a copyeditor, a proofreader and another section’s editor', async () => {
    const a = await scheduled();
    const author = (await loginAs(t, { roles: ['author'] })).agent;
    const reviewer = (await loginAs(t, { roles: ['reviewer'] })).agent;
    const copyeditor = (await loginAs(t, { roles: ['copyeditor'] })).agent;
    const proofreader = (await loginAs(t, { roles: ['proofreader'] })).agent;
    const outsider = (await loginAs(t, { roles: [{ role: 'section_editor', section_id: await sectionId(t.db, 'biomedical-science-diagnostics') }] })).agent;
    for (const agent of [author, reviewer, copyeditor, proofreader, outsider]) {
      await agent.get(deposits(a.id)).expect(403);
      await agent.post(`${deposits(a.id)}/crossref`).expect(403);
      await agent.post(`${deposits(a.id)}/preservation`).expect(403);
    }
    expect(t.crossref.submitted).toHaveLength(0);
  });

  it('answers 403 to a layout editor who is an author of the paper', async () => {
    const a = await scheduled();
    await t.db.query(`INSERT INTO user_roles (journal_id, user_id, role) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 'layout_editor')`, [a.submitter.id]);
    await t.db.query('UPDATE users SET mfa_enabled_at = NULL WHERE id = $1', [a.submitter.id]);
    const agent = await login(t, a.submitter, { mfa: false });
    const res = await agent.post(`${deposits(a.id)}/crossref`);
    expect([401, 403]).toContain(res.status);
    expect(t.crossref.submitted).toHaveLength(0);
  });

  it('lets the section’s editor and a layout editor deposit', async () => {
    const a = await scheduled();
    const se = (await loginAs(t, { roles: [{ role: 'section_editor', section_id: await sectionId(t.db, 'molecular-biology-genetics') }] })).agent;
    await se.get(deposits(a.id)).expect(200);
    const layout = (await loginAs(t, { roles: ['layout_editor'] })).agent;
    await layout.post(`${deposits(a.id)}/crossref`).expect(201);
  });

  it('answers 403 to everyone but the site admin and Journal Manager on the DOAJ export', async () => {
    await eic.get('/admin/deposits/doaj-export.json').expect(403);
    const se = (await loginAs(t, { roles: [{ role: 'section_editor', section_id: await sectionId(t.db, 'molecular-biology-genetics') }] })).agent;
    await se.get('/admin/deposits/doaj-export.json').expect(403);
  });
});

describe('Crossref', () => {
  it('validates, sends, stores the batch id, then confirms from the submission log and checks the DOI resolves', async () => {
    const a = await scheduled();
    const sent = await jm.post(`${deposits(a.id)}/crossref`).expect(201);
    expect(sent.body).toMatchObject({ target: 'crossref', status: 'submitted', attempts: 1 });
    expect(t.crossref.submitted).toHaveLength(1);
    expect(t.crossref.submitted[0]!.batchId).toBe(sent.body.batch_id);
    expect(t.crossref.submitted[0]!.xml).toContain(`<doi>${a.doi}</doi><resource>${WEB}/articles/${a.slug}</resource>`);

    const checked = await jm.post(`${deposits(a.id)}/crossref/check`).expect(200);
    expect(checked.body).toMatchObject({ status: 'succeeded', message: 'Successfully added' });
    expect(checked.body.confirmed_at).not.toBeNull();
    expect(checked.body.doi_resolved_at).not.toBeNull();

    const { rows } = await t.db.query(`SELECT action FROM audit_events WHERE subject_type = 'article' AND subject_id = $1 ORDER BY occurred_at`, [a.id]);
    expect(rows.map((r) => r.action)).toEqual(['deposit.crossref_submitted', 'deposit.crossref_confirmed']);
  });

  it('serves the deposit XML for inspection', async () => {
    const a = await scheduled();
    const res = await jm.get(`${deposits(a.id)}/crossref.xml`).expect(200);
    expect(res.headers['content-type']).toContain('application/xml');
    expect(res.text).toContain('<doi_batch version="5.3.1"');
  });

  it('confirms a deposit whose DOI does not resolve yet, and records that it does not', async () => {
    const a = await scheduled();
    await jm.post(`${deposits(a.id)}/crossref`).expect(201);
    services({ doi: 'unregistered' });
    const res = await jm.post(`${deposits(a.id)}/crossref/check`).expect(200);
    expect(res.body).toMatchObject({ status: 'succeeded', doi_resolved_at: null });
  });

  it('refuses to send a deposit that does not validate — the placeholder prefix — and sends nothing', async () => {
    const a = await scheduled({ doiPrefix: '10.XXXXX' });
    const res = await jm.post(`${deposits(a.id)}/crossref`).expect(422);
    expect(res.body.code).toBe('crossref_schema');
    expect(res.body.errors.join(' ')).toContain('10.XXXXX');
    expect(t.crossref.submitted).toHaveLength(0);
  });

  it('marks a rejected deposit failed and alerts the Editor-in-Chief and Journal Managers', async () => {
    const a = await scheduled();
    await jm.post(`${deposits(a.id)}/crossref`).expect(201);
    t.crossref.next = 'failure';
    t.mail.sent.length = 0;
    const res = await jm.post(`${deposits(a.id)}/crossref/check`).expect(200);
    expect(res.body).toMatchObject({ status: 'failed', message: 'Record not processed because of an invalid ISSN' });
    expect(t.mail.sent.some((m) => m.subject === 'JBI compliance alert: Crossref rejected a deposit')).toBe(true);
  });

  it('retries a send that failed with backoff, then fails and alerts after the last attempt', { timeout: 120_000 }, async () => {
    const a = await scheduled();
    t.crossref.failSubmit = true;
    const first = await jm.post(`${deposits(a.id)}/crossref`).expect(201);
    expect(first.body).toMatchObject({ status: 'pending', attempts: 1 });
    expect(new Date(first.body.next_attempt_at).getTime()).toBeGreaterThan(Date.now());

    const svc = t.app.get(DepositsService);
    t.mail.sent.length = 0;
    const later = new Date(Date.now() + 365 * 86400_000);
    for (let i = 1; i < MAX_ATTEMPTS; i++) await svc.runDue(t.jbi, later, [a.id]);
    const { rows } = await t.db.query(`SELECT status, attempts, alerted_at FROM deposits WHERE article_id = $1 AND target = 'crossref'`, [a.id]);
    expect(rows[0]).toMatchObject({ status: 'failed', attempts: MAX_ATTEMPTS });
    expect(rows[0]!.alerted_at).not.toBeNull();
    expect(t.mail.sent.some((m) => m.subject === 'JBI compliance alert: Crossref deposit failed')).toBe(true);
  });

  it('the job reads the submission log of a submitted deposit', async () => {
    const a = await scheduled();
    await jm.post(`${deposits(a.id)}/crossref`).expect(201);
    await t.app.get(DepositsService).runDue(t.jbi, new Date(Date.now() + 86400_000), [a.id]);
    const { rows } = await t.db.query(`SELECT status FROM deposits WHERE article_id = $1 AND target = 'crossref'`, [a.id]);
    expect(rows[0]!.status).toBe('succeeded');
  });
});

describe('preservation', () => {
  it('stores the receipt per article', async () => {
    const a = await scheduled();
    const res = await jm.post(`${deposits(a.id)}/preservation`).expect(201);
    expect(res.body).toMatchObject({ target: 'preservation', status: 'succeeded' });
    expect(res.body.receipt_id).toMatch(/^mock-/);
    expect(t.preservation.deposited[0]!).toMatchObject({ articleId: a.id, doi: a.doi, pdfUrl: `${process.env.PUBLIC_FILES_URL}/galleys/${a.id}.pdf` });
  });

  it('keeps a failed preservation deposit pending for the job to retry', async () => {
    const a = await scheduled();
    t.preservation.fail = true;
    const res = await jm.post(`${deposits(a.id)}/preservation`).expect(201);
    expect(res.body).toMatchObject({ status: 'pending', receipt_id: null, message: 'Preservation service unavailable' });
  });
});

describe('publish gate with deposits required', () => {
  it('throws while Crossref is unconfirmed and there is no preservation receipt; publishes once both are in', async () => {
    const a = await scheduled();
    const refused = await jm.post(`/production/articles/${a.id}/publish`).expect(422);
    expect(refused.body.failed).toEqual(['crossref_confirmed', 'preservation_receipt']);

    await jm.post(`${deposits(a.id)}/crossref`).expect(201);
    const stillRefused = await jm.post(`/production/articles/${a.id}/publish`).expect(422);
    expect(stillRefused.body.failed).toEqual(['crossref_confirmed', 'preservation_receipt']); // submitted is not confirmed

    await jm.post(`${deposits(a.id)}/crossref/check`).expect(200);
    expect((await jm.post(`/production/articles/${a.id}/publish`).expect(422)).body.failed).toEqual(['preservation_receipt']);

    await jm.post(`${deposits(a.id)}/preservation`).expect(201);
    await jm.post(`/production/articles/${a.id}/publish`).expect(204);
  });

  it('re-deposits with Crossref when the article’s issue is published', async () => {
    const a = await scheduled();
    await jm.post(`${deposits(a.id)}/crossref`).expect(201);
    await jm.post(`${deposits(a.id)}/crossref/check`).expect(200);
    await jm.post(`${deposits(a.id)}/preservation`).expect(201);
    await jm
      .post(`/admin/issues/${a.issue.public_id}/publish`)
      .send({ justification: WHY, override: { justification: 'Test issue with a single research article.' } })
      .expect(204);
    const { rows } = await t.db.query(`SELECT status, message FROM deposits WHERE article_id = $1 AND target = 'crossref'`, [a.id]);
    expect(rows[0]).toEqual({ status: 'pending', message: 'Re-deposit queued' });
  });
});

describe('admin: re-trigger a deposit', () => {
  // Three schema validations (libxml2 in WebAssembly recompiles the Crossref
  // XSD each time): over 30 s on a loaded machine.
  it('re-sends a failed Crossref deposit with a justification, audited, and lists deposit status per article', { timeout: 120_000 }, async () => {
    const a = await scheduled();
    await jm.post(`${deposits(a.id)}/crossref`).expect(201);
    t.crossref.next = 'failure';
    await jm.post(`${deposits(a.id)}/crossref/check`).expect(200);
    t.crossref.next = 'success';

    await jm.post(`/admin/articles/${a.id}/redeposit`).send({ target: 'crossref' }).expect(400); // no justification
    const res = await jm.post(`/admin/articles/${a.id}/redeposit`).send({ target: 'crossref', justification: 'ISSN corrected; re-sending.' }).expect(201);
    expect(res.body).toMatchObject({ status: 'submitted', attempts: 2 });
    expect(t.crossref.submitted).toHaveLength(2);
    const { rows } = await t.db.query(`SELECT payload FROM audit_events WHERE action = 'admin.redeposit' AND subject_id = $1`, [a.id]);
    expect(rows[0]!.payload).toMatchObject({ justification: 'ISSN corrected; re-sending.', target: 'crossref', status: 'submitted' });

    const list = await jm.get(`/admin/articles?q=${encodeURIComponent(a.doi)}`).expect(200);
    expect(list.body[0].deposits).toEqual({ crossref: 'submitted' });
  });

  it('answers 403 to the Editor-in-Chief and a section editor', async () => {
    const a = await scheduled();
    await eic.post(`/admin/articles/${a.id}/redeposit`).send({ target: 'crossref', justification: 'Trying to re-send.' }).expect(403);
    expect(t.crossref.submitted).toHaveLength(0);
  });
});

describe('DOAJ export', () => {
  const schema = JSON.parse(
    readFileSync(join(dirname(require.resolve('@jbi/shared/package.json')), 'schemas', 'doaj', 'incoming-article.schema.json'), 'utf8'),
  ) as object;
  const ajv = new Ajv({ allErrors: true });
  addFormats(ajv);
  const validate = ajv.compile(schema);

  it('exports schema-valid metadata for published articles as a file, and records the export', async () => {
    const a = await createArticle(t.db, { doiPrefix: '10.5555' });
    const res = await jm.get(`/admin/deposits/doaj-export.json?article=${a.id}`).expect(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="jbi-doaj-articles.json"'); // the journal's slug
    expect(res.body).toHaveLength(1);
    for (const record of res.body) expect(validate(record), JSON.stringify(validate.errors)).toBe(true);
    const { rows } = await t.db.query(`SELECT status, message FROM deposits WHERE article_id = $1 AND target = 'doaj'`, [a.id]);
    expect(rows[0]).toEqual({ status: 'submitted', message: 'Exported to file; upload awaits DOAJ acceptance' });
  });
});
