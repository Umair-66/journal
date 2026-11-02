import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { makeDocx, PDF_BYTES } from './docx';
import { reviewed } from './fixtures';
import { createTestApp, login, loginAs, sectionId, type TestApp, type TestUser } from './helpers';
import { createArticle } from './publishing-fixtures';

let t: TestApp;
let admin: TestAgent;
const WHY = 'Scheduled by the Editor-in-Chief.';

beforeAll(async () => {
  t = await createTestApp();
  admin = (await loginAs(t, { roles: ['journal_manager'] })).agent;
});
afterAll(async () => {
  await t.close();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

// The public galley URL is fetched by the publish gate. Answer it the way the
// public bucket does — or doesn't.
function galleyServer(status = 200, contentType = 'application/pdf') {
  const real = globalThis.fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith(String(process.env.PUBLIC_FILES_URL))) {
        return new Response(status === 200 ? '%PDF-1.4' : 'no', { status, headers: { 'content-type': contentType } });
      }
      return real(input as RequestInfo, init);
    }),
  );
}

// An accepted submission with its editor, author and production staff.
async function accepted() {
  const w = await reviewed(t);
  await w.editorAgent.put(`/editorial/submissions/${w.id}/similarity`).send({ total: 5, max_source: 1 }).expect(204);
  await w.editorAgent.post(`/editorial/submissions/${w.id}/decisions`).send({ decision: 'accept', letter_to_author: 'We are pleased to accept your manuscript.' }).expect(204);
  const copyeditor = await loginAs(t, { roles: ['copyeditor'] });
  const layout = await loginAs(t, { roles: ['layout_editor'] });
  const proofreader = await loginAs(t, { roles: ['proofreader'] });
  return { ...w, copyeditor, layout, proofreader };
}

type Accepted = Awaited<ReturnType<typeof accepted>>;

async function throughGalley(w: Accepted) {
  await w.editorAgent.post(`/production/submissions/${w.id}/start`).expect(204);
  await w.copyeditor.agent.post(`/production/submissions/${w.id}/copyedits`).attach('file', await makeDocx(), 'copyedited.docx').expect(204);
  let view = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
  await w.authorAgent.post(`/submissions/${w.id}/production/${view.body.production.at(-1).id}/respond`).send({ approve: true }).expect(204);
  await w.editorAgent.post(`/production/submissions/${w.id}/start-proofreading`).expect(204);
  await w.layout.agent.post(`/production/submissions/${w.id}/proofs`).attach('file', PDF_BYTES, 'proof.pdf').expect(204);
  view = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
  const proof = view.body.production.at(-1).id;
  await w.authorAgent.post(`/submissions/${w.id}/production/${proof}/respond`).send({ approve: true }).expect(204);
  await w.proofreader.agent.post(`/production/submissions/${w.id}/rounds/${proof}/sign-off`).expect(204);
  await w.layout.agent.post(`/production/submissions/${w.id}/galley`).expect(204);
  const prod = await w.editorAgent.get(`/production/submissions/${w.id}`).expect(200);
  return prod.body.article.id as string;
}

async function newIssue(status: 'future' | 'in_preparation' = 'in_preparation') {
  const volume = 700000 + Math.floor(Math.random() * 99999);
  const res = await admin.post('/admin/issues').send({ volume, number: 2, year: 2027, scheduled_for: '2027-06-30', justification: WHY }).expect(201);
  if (status === 'in_preparation') await admin.patch(`/admin/issues/${res.body.id}`).send({ status, justification: WHY }).expect(204);
  return { id: res.body.id as string, volume, number: 2 };
}

describe('copyediting and proofing', () => {
  it('runs copyedit → author changes → new version → approval → proof → sign-offs → public galley', async () => {
    const w = await accepted();
    await w.editorAgent.post(`/production/submissions/${w.id}/start`).expect(204);
    await w.editorAgent.post(`/production/submissions/${w.id}/start`).expect(409);

    // Copyedit, version 1: the author asks for changes.
    await w.copyeditor.agent.post(`/production/submissions/${w.id}/copyedits`).field('note', 'Units standardised.').attach('file', await makeDocx(), 'ce1.docx').expect(204);
    expect(t.mail.to(w.author.email).at(-1)!.subject).toContain('Copyedited manuscript ready');
    await w.copyeditor.agent.post(`/production/submissions/${w.id}/copyedits`).attach('file', await makeDocx(), 'ce1b.docx').expect(409); // awaiting the author
    let view = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
    const v1 = view.body.production[0];
    expect(v1).toMatchObject({ stage: 'copyediting', version: 1, note: 'Units standardised.', author_response: null });
    await w.authorAgent.post(`/submissions/${w.id}/production/${v1.id}/respond`).send({ approve: false }).expect(400);
    await w.authorAgent.post(`/submissions/${w.id}/production/${v1.id}/respond`).send({ approve: false, comment: 'Table 2 lost its footnotes.' }).expect(204);
    await w.editorAgent.post(`/production/submissions/${w.id}/start-proofreading`).expect(409); // not approved

    // Version 2: approved.
    await w.copyeditor.agent.post(`/production/submissions/${w.id}/copyedits`).attach('file', await makeDocx(), 'ce2.docx').expect(204);
    view = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
    const v2 = view.body.production[1];
    await w.authorAgent.post(`/submissions/${w.id}/production/${v1.id}/respond`).send({ approve: true }).expect(409); // old version
    await w.authorAgent.post(`/submissions/${w.id}/production/${v2.id}/respond`).send({ approve: true }).expect(204);
    await w.editorAgent.post(`/production/submissions/${w.id}/start-proofreading`).expect(204);

    // Proof: author and editor both sign off; then the galley goes public.
    await w.layout.agent.post(`/production/submissions/${w.id}/proofs`).attach('file', PDF_BYTES, 'proof.pdf').expect(204);
    view = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
    const proof = view.body.production.find((p: { stage: string }) => p.stage === 'proofreading');
    await w.layout.agent.post(`/production/submissions/${w.id}/galley`).expect(409); // no sign-offs yet
    await w.authorAgent.post(`/submissions/${w.id}/production/${proof.id}/respond`).send({ approve: true }).expect(204);
    await w.layout.agent.post(`/production/submissions/${w.id}/galley`).expect(409); // editor has not signed off
    await w.proofreader.agent.post(`/production/submissions/${w.id}/rounds/${proof.id}/sign-off`).expect(204);
    await w.layout.agent.post(`/production/submissions/${w.id}/galley`).expect(204);

    galleyServer(200);
    const prod = await w.editorAgent.get(`/production/submissions/${w.id}`).expect(200);
    expect(prod.body.stage).toBe('scheduled');
    expect(prod.body.article.galley_url).toBe(`${process.env.PUBLIC_FILES_URL}/journals/${t.jbi}/galleys/${prod.body.article.id}.pdf`);
    expect(t.storage.objects.get(`${process.env.S3_BUCKET_PUBLIC}/journals/${t.jbi}/galleys/${prod.body.article.id}.pdf`)?.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(prod.body.publishable).toMatchObject({ ok: false, failed: ['doi'] }); // not in an issue yet

    const actions = (await t.db.query<{ action: string }>(`SELECT action FROM audit_events WHERE subject_id = $1 AND action LIKE 'production.%' ORDER BY id`, [w.id])).rows.map((r) => r.action);
    expect(actions).toEqual([
      'production.started',
      'production.copyedit_uploaded',
      'production.copyedit_changes_requested',
      'production.copyedit_uploaded',
      'production.copyedit_approved',
      'production.proofreading_started',
      'production.proof_uploaded',
      'production.proof_approved',
      'production.proof_signed_off',
      'production.galley_published',
    ]);
  });

  it('accepts only .docx copyedits and .pdf proofs', async () => {
    const w = await accepted();
    await w.editorAgent.post(`/production/submissions/${w.id}/start`).expect(204);
    await w.copyeditor.agent.post(`/production/submissions/${w.id}/copyedits`).attach('file', PDF_BYTES, 'ce.pdf').expect(422);
    await w.copyeditor.agent.post(`/production/submissions/${w.id}/copyedits`).attach('file', Buffer.from('not a zip'), 'ce.docx').expect(422);
  });
});

describe('production guard', () => {
  it('answers 403 to each role outside its part of production', async () => {
    const w = await accepted();
    await w.copyeditor.agent.post(`/production/submissions/${w.id}/start`).expect(403); // editors start production
    await w.editorAgent.post(`/production/submissions/${w.id}/start`).expect(204);
    await w.layout.agent.post(`/production/submissions/${w.id}/copyedits`).attach('file', await makeDocx(), 'x.docx').expect(403);
    await w.proofreader.agent.post(`/production/submissions/${w.id}/copyedits`).attach('file', await makeDocx(), 'x.docx').expect(403);
    await w.copyeditor.agent.post(`/production/submissions/${w.id}/copyedits`).attach('file', await makeDocx(), 'x.docx').expect(204);
    await w.copyeditor.agent.post(`/production/submissions/${w.id}/galley`).expect(403);
  });

  it('answers 403 to an author, a reviewer and another section’s editor on production routes', async () => {
    const w = await accepted();
    const outsider = await loginAs(t, { roles: [{ role: 'section_editor', section_id: await sectionId(t.db, 'biomedical-science-diagnostics') }] });
    await w.authorAgent.get('/production').expect(403);
    await w.reviewers[0]!.agent.get(`/production/submissions/${w.id}`).expect(403);
    await outsider.agent.get(`/production/submissions/${w.id}`).expect(403);
    await outsider.agent.post(`/production/submissions/${w.id}/start`).expect(403);
    const list = await outsider.agent.get('/production').expect(200);
    expect(list.body.map((s: { id: string }) => s.id)).not.toContain(w.id);
  });

  it('answers 403 to a copyeditor who is an author of the paper', async () => {
    const w = await accepted();
    await t.db.query(`INSERT INTO user_roles (journal_id, user_id, role) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 'copyeditor')`, [w.author.id]);
    const agent = await login(t, w.author as TestUser);
    await agent.get(`/production/submissions/${w.id}`).expect(403);
  });

  it('answers 403 when someone other than the author responds to a copyedit', async () => {
    const w = await accepted();
    await w.editorAgent.post(`/production/submissions/${w.id}/start`).expect(204);
    await w.copyeditor.agent.post(`/production/submissions/${w.id}/copyedits`).attach('file', await makeDocx(), 'ce.docx').expect(204);
    const round = (await w.authorAgent.get(`/submissions/${w.id}`)).body.production[0].id;
    const other = await loginAs(t);
    await other.agent.post(`/submissions/${w.id}/production/${round}/respond`).send({ approve: true }).expect(403);
  });
});

describe('DOIs and issue assembly', () => {
  it('mints 10.PREFIX/jbi.v{volume}i{issue}.{n} on assignment, never reusing a number', async () => {
    const issue = await newIssue();
    const a1 = await createArticle(t.db, { published: false });
    const a2 = await createArticle(t.db, { published: false });
    await t.db.query('UPDATE articles SET doi = NULL, slug = $2 WHERE id = $1', [a1.id, `pending-${a1.id}`]);
    await t.db.query('UPDATE articles SET doi = NULL, slug = $2 WHERE id = $1', [a2.id, `pending-${a2.id}`]);

    await admin.post(`/admin/issues/${issue.id}/articles`).send({ article_id: a1.id, justification: WHY }).expect(204);
    await admin.post(`/admin/issues/${issue.id}/articles`).send({ article_id: a2.id, justification: WHY }).expect(204);
    const rows = (await t.db.query<{ id: string; doi: string; slug: string }>('SELECT id, doi, slug FROM articles WHERE id = ANY($1) ORDER BY doi', [[a1.id, a2.id]])).rows;
    expect(rows.map((r) => r.doi)).toEqual([`10.XXXXX/jbi.v${issue.volume}i2.1`, `10.XXXXX/jbi.v${issue.volume}i2.2`]);
    expect(rows[0]!.slug).toBe(`jbi.v${issue.volume}i2.1`);
    const issueRow = await admin.get(`/admin/issues/${issue.id}`).expect(200);
    expect(issueRow.body.doi).toBe(`10.XXXXX/jbi.v${issue.volume}i2`);

    const audit = await t.db.one<{ payload: { doi: string } }>(
      `SELECT payload FROM audit_events WHERE subject_id = $1 AND action = 'admin.issue_article_added' ORDER BY id DESC LIMIT 1`,
      [issue.id],
    );
    expect(audit!.payload.doi).toBe(`10.XXXXX/jbi.v${issue.volume}i2.2`);
  });
});

describe('publish gate', () => {
  it('publishes online first, then the article gains volume, issue and pages with its issue', async () => {
    const w = await accepted();
    const articleId = await throughGalley(w);
    const issue = await newIssue();
    await admin.post(`/admin/issues/${issue.id}/articles`).send({ article_id: articleId, justification: WHY }).expect(204);

    galleyServer(200);
    const prod = await w.editorAgent.get(`/production/submissions/${w.id}`).expect(200);
    expect(prod.body.publishable).toEqual({ ok: true, failed: [], reasons: [] });
    await w.editorAgent.post(`/production/articles/${articleId}/publish`).expect(204);
    await w.editorAgent.post(`/production/articles/${articleId}/publish`).expect(409);

    const slug = prod.body.article.slug;
    let pub = await t.http().get(`/public/articles/${slug}`).expect(200);
    expect(pub.body).toMatchObject({ doi: `10.XXXXX/jbi.v${issue.volume}i2.1`, volume: null, issue: null });
    expect(t.mail.to(w.author.email).at(-1)!.subject).toContain('Your article is published');

    await admin.put(`/admin/issues/${issue.id}/order`).send({ articles: [{ article_id: articleId, first_page: 1, last_page: 14 }], justification: WHY }).expect(204);
    await admin.post(`/admin/issues/${issue.id}/publish`).send({ justification: WHY, override: { justification: 'Test issue with one article.' } }).expect(204);
    pub = await t.http().get(`/public/articles/${slug}`).expect(200);
    expect(pub.body).toMatchObject({ volume: issue.volume, issue: 2, first_page: 1, last_page: 14 });
    expect((await w.authorAgent.get(`/submissions/${w.id}`)).body.stage).toBe('published');
  });

  it('refuses publication without a DOI, naming the check, and changes nothing', async () => {
    const w = await accepted();
    const articleId = await throughGalley(w);
    galleyServer(200);
    const res = await w.editorAgent.post(`/production/articles/${articleId}/publish`).expect(422);
    expect(res.body).toMatchObject({ gate: 'publish', failed: ['doi'] });
    const row = await t.db.one<{ published_at: Date | null }>('SELECT published_at FROM articles WHERE id = $1', [articleId]);
    expect(row!.published_at).toBeNull();
    expect((await w.authorAgent.get(`/submissions/${w.id}`)).body.stage).toBe('scheduled');
  });

  it('refuses publication when the galley is not publicly reachable', async () => {
    const w = await accepted();
    const articleId = await throughGalley(w);
    const issue = await newIssue();
    await admin.post(`/admin/issues/${issue.id}/articles`).send({ article_id: articleId, justification: WHY }).expect(204);
    galleyServer(403, 'application/xml');
    const res = await w.editorAgent.post(`/production/articles/${articleId}/publish`).expect(422);
    expect(res.body.failed).toEqual(['galley_reachable']);
    galleyServer(200, 'text/html'); // a login page is not a PDF
    expect((await w.editorAgent.post(`/production/articles/${articleId}/publish`).expect(422)).body.failed).toEqual(['galley_reachable']);
  });

  it('refuses publication an administrator has blocked', async () => {
    const w = await accepted();
    const articleId = await throughGalley(w);
    const issue = await newIssue();
    await admin.post(`/admin/issues/${issue.id}/articles`).send({ article_id: articleId, justification: WHY }).expect(204);
    await admin.post(`/admin/submissions/${w.id}/block-publication`).send({ justification: WHY }).expect(204);
    galleyServer(200);
    expect((await w.editorAgent.post(`/production/articles/${articleId}/publish`).expect(422)).body.failed).toEqual(['publication_not_blocked']);
  });

  it('refuses publication when a required Google Scholar tag cannot be built from the record', async () => {
    const w = await accepted();
    const articleId = await throughGalley(w);
    const issue = await newIssue();
    await admin.post(`/admin/issues/${issue.id}/articles`).send({ article_id: articleId, justification: WHY }).expect(204);
    galleyServer(200);
    // No contributor with both names → no citation_author → not indexable.
    await t.db.query(`UPDATE contributors SET given_name = ' ' WHERE submission_id = $1`, [w.id]);
    const res = await w.editorAgent.post(`/production/articles/${articleId}/publish`).expect(422);
    expect(res.body.failed).toEqual(['scholar_tags']);
    expect(res.body.reasons.join(' ')).toContain('citation_author');
  });

  it('runs the publish gate on every unpublished article when an issue goes out', async () => {
    const issue = await newIssue();
    const noGalley = await createArticle(t.db, { published: false, galley: false });
    await t.db.query('UPDATE articles SET doi = NULL, slug = $2 WHERE id = $1', [noGalley.id, `pending-${noGalley.id}`]);
    await admin.post(`/admin/issues/${issue.id}/articles`).send({ article_id: noGalley.id, justification: WHY }).expect(204);
    galleyServer(200);
    const res = await admin.post(`/admin/issues/${issue.id}/publish`).send({ justification: WHY, override: { justification: 'Test issue.' } }).expect(422);
    expect(res.body.gate).toBe('publish');
    expect(res.body.failed).toContain('galley');
    const row = await t.db.one<{ status: string }>('SELECT status FROM issues WHERE public_id = $1', [issue.id]);
    expect(row!.status).toBe('in_preparation');
    const art = await t.db.one<{ published_at: Date | null }>('SELECT published_at FROM articles WHERE id = $1', [noGalley.id]);
    expect(art!.published_at).toBeNull();
  });

});

describe('production files', () => {
  it('lets a copyeditor download the manuscript, and refuses a reviewer (403)', async () => {
    const w = await accepted();
    await w.editorAgent.post(`/production/submissions/${w.id}/start`).expect(204);
    const files = (await w.authorAgent.get(`/submissions/${w.id}`)).body.files;
    const res = await w.copyeditor.agent.get(`/production/submissions/${w.id}/files/${files[0].id}/url`).expect(200);
    expect(res.body.expires_in).toBe(900);
    await w.reviewers[0]!.agent.get(`/production/submissions/${w.id}/files/${files[0].id}/url`).expect(403);
  });
});
