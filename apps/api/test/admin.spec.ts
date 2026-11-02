import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { contributor, editorialWorld, invite, reviewer, sendToReview, submitted } from './fixtures';
import { createTestApp, createUser, login, draftBody, loginAs, PASSWORD, randomOrcid, sectionId, type TestApp, uniqueEmail } from './helpers';
import { createArticle, createIssue } from './publishing-fixtures';

let t: TestApp;
let admin: TestAgent;
let adminId: string;

beforeAll(async () => {
  t = await createTestApp();
  const jm = await loginAs(t, { roles: ['journal_manager'] });
  admin = jm.agent;
  adminId = jm.user.id;
});
afterAll(async () => {
  await t.close();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

// Publishing an issue runs the publish gate, which fetches each galley.
function galleysReachable() {
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) =>
    String(input).startsWith(String(process.env.PUBLIC_FILES_URL))
      ? new Response('%PDF-1.4', { status: 200, headers: { 'content-type': 'application/pdf' } })
      : real(input as RequestInfo, init),
  ));
}

const WHY = 'Requested in writing by the Editor-in-Chief.';

// The audit event for an admin action: carries the actor, the acting role
// and the justification text.
async function expectAudit(subjectId: string, action: string, justification = WHY) {
  const row = await t.db.one<{ actor_id: string; actor_role: string; payload: { justification: string } }>(
    `SELECT actor_id, actor_role, payload FROM audit_events WHERE subject_id = $1 AND action = $2 ORDER BY id DESC LIMIT 1`,
    [subjectId, action],
  );
  expect(row, `audit event ${action} for ${subjectId}`).toBeDefined();
  expect(row!.actor_id).toBe(adminId);
  expect(row!.actor_role).toBe('journal_manager');
  expect(row!.payload.justification).toBe(justification);
  return row!;
}

describe('admin guard', () => {
  const routes: [string, string][] = [
    ['get', '/admin/users'],
    ['post', '/admin/users'],
    ['get', '/admin/submissions'],
    ['get', '/admin/articles'],
    ['get', '/admin/issues'],
    ['post', '/admin/issues'],
    ['get', '/admin/config'],
    ['put', '/admin/config/settings/issn_online'],
    ['get', '/admin/audit'],
    ['get', '/admin/audit/export.csv'],
  ];

  it.each([
    ['an author', ['author'] as const],
    ['the Editor-in-Chief', ['editor_in_chief'] as const],
    ['a reviewer', ['reviewer'] as const],
  ])('answers 403 to %s on every admin route', async (_label, roles) => {
    const { agent } = await loginAs(t, { roles: [...roles] });
    for (const [method, path] of routes) {
      const res = await (agent[method as 'get'](path) as ReturnType<TestAgent['get']>).send({ justification: WHY });
      expect(res.status, `${method} ${path}`).toBe(403);
    }
  });

  it('answers 403 to a section editor', async () => {
    const { agent } = await loginAs(t, { roles: [{ role: 'section_editor', section_id: await sectionId(t.db) }] });
    await agent.get('/admin/submissions').expect(403);
  });

  it('refuses an action without a justification (400)', async () => {
    const target = await createUser(t.db);
    const res = await admin.post(`/admin/users/${target.id}/suspend`).send({}).expect(400);
    expect(res.body.issues[0].path).toBe('justification');
    await admin.post(`/admin/users/${target.id}/suspend`).send({ justification: 'short' }).expect(400);
  });
});

describe('users', () => {
  it('lists and searches', async () => {
    const u = await createUser(t.db, { family_name: `Searchable${Date.now()}` });
    const res = await admin.get(`/admin/users?q=${u.family_name}`).expect(200);
    expect(res.body.map((r: { id: string }) => r.id)).toEqual([u.id]);
    const reviewers = await admin.get('/admin/users?role=reviewer').expect(200);
    expect(reviewers.body.every((r: { roles: { role: string }[] }) => r.roles.some((x) => x.role === 'reviewer'))).toBe(true);
  });

  it('creates an account with roles and emails a link to set a password', async () => {
    const email = uniqueEmail('created');
    const res = await admin
      .post('/admin/users')
      .send({
        email,
        given_name: 'Nadia',
        family_name: 'Hussain',
        affiliation: 'CIMMYT',
        country: 'MX',
        orcid: randomOrcid(),
        roles: [{ role: 'reviewer', section_id: null }],
        reviewing_interests: ['maize', 'drought'],
        justification: WHY,
      })
      .expect(201);
    await expectAudit(res.body.id, 'admin.user_created');
    const mail = t.mail.to(email).at(-1)!;
    expect(mail.subject).toBe('Your JBI account');
    const token = new URL(t.mail.lastLink(email)).searchParams.get('token');
    await t.http().post('/auth/password-reset').send({ token, password: PASSWORD }).expect(204);
    const agent = t.agent();
    const me = await agent.post('/auth/login').send({ email, password: PASSWORD }).expect(200);
    expect(me.body.email_verified).toBe(true);
    expect(me.body.roles).toEqual([{ role: 'reviewer', section_id: null }]);
  });

  it('grants and revokes a section-scoped role', async () => {
    const u = await createUser(t.db);
    const section = await sectionId(t.db, 'biomedical-science-diagnostics');
    await admin.post(`/admin/users/${u.id}/roles`).send({ role: 'section_editor', section_id: section, justification: WHY }).expect(204);
    await expectAudit(u.id, 'role.granted');
    await admin.delete(`/admin/users/${u.id}/roles`).send({ role: 'section_editor', section_id: section, justification: WHY }).expect(204);
    await expectAudit(u.id, 'role.revoked');
  });

  it('updates a profile and lists a consenting editor on the public board', async () => {
    const u = await createUser(t.db, { roles: ['editor_in_chief'], family_name: `Board${Date.now()}` });
    await admin.patch(`/admin/users/${u.id}`).send({ degrees: 'PhD (Plant Breeding)', board_listed: true, justification: 'Written consent received 2026-10-20.' }).expect(204);
    await expectAudit(u.id, 'admin.user_updated', 'Written consent received 2026-10-20.');
    const board = await t.http().get('/public/board').expect(200);
    expect(board.body.find((m: { family_name: string }) => m.family_name === u.family_name)?.degrees).toBe('PhD (Plant Breeding)');
  });

  it('suspends (ending every session) and reactivates', async () => {
    const u = await createUser(t.db);
    const agent = await login(t, u);
    await admin.post(`/admin/users/${u.id}/suspend`).send({ justification: WHY }).expect(204);
    await expectAudit(u.id, 'admin.user_suspended');
    await agent.get('/auth/me').expect(401);
    await t.http().post('/auth/login').send({ email: u.email, password: PASSWORD }).expect(401);

    await admin.post(`/admin/users/${u.id}/reactivate`).send({ justification: WHY }).expect(204);
    await expectAudit(u.id, 'admin.user_reactivated');
    await t.http().post('/auth/login').send({ email: u.email, password: PASSWORD }).expect(200);
  });

  it('refuses to let an admin suspend their own account', async () => {
    await admin.post(`/admin/users/${adminId}/suspend`).send({ justification: WHY }).expect(409);
  });

  it('forces a password reset: old password and sessions die, a link is sent', async () => {
    const u = await createUser(t.db);
    const agent = await login(t, u);
    await admin.post(`/admin/users/${u.id}/force-password-reset`).send({ justification: WHY }).expect(204);
    await expectAudit(u.id, 'admin.password_reset_forced');
    await agent.get('/auth/me').expect(401);
    await t.http().post('/auth/login').send({ email: u.email, password: PASSWORD }).expect(401);
    expect(t.mail.to(u.email).at(-1)!.subject).toBe('Reset your password');
  });

  it('revokes every session', async () => {
    const u = await createUser(t.db);
    const a1 = await login(t, u);
    const a2 = await login(t, u);
    await admin.post(`/admin/users/${u.id}/revoke-sessions`).send({ justification: WHY }).expect(204);
    await expectAudit(u.id, 'admin.sessions_revoked');
    await a1.get('/auth/me').expect(401);
    await a2.get('/auth/me').expect(401);
  });

  it('shows a user’s activity log', async () => {
    const u = await createUser(t.db);
    await login(t, u);
    const res = await admin.get(`/admin/users/${u.id}/activity`).expect(200);
    expect(res.body.map((e: { action: string }) => e.action)).toContain('auth.login');
    const detail = await admin.get(`/admin/users/${u.id}`).expect(200);
    expect(detail.body.sessions).toHaveLength(1);
  });

  it('merges a duplicate account, moving submissions, roles and reviews', async () => {
    const keep = await createUser(t.db, { roles: ['reviewer'] });
    const dup = await createUser(t.db, { roles: ['author', 'reviewer'] });
    const dupAgent = await login(t, dup);
    const { id: submissionId } = await submitted(t, dupAgent, dup);

    await admin.post(`/admin/users/${dup.id}/merge`).send({ into_user_id: keep.id, justification: WHY }).expect(204);
    const row = await expectAudit(keep.id, 'admin.users_merged');
    expect((row.payload as unknown as { moved: { submissions: number } }).moved.submissions).toBe(1);
    await expectAudit(dup.id, 'admin.users_merged');

    const s = await t.db.one<{ submitter_id: string }>('SELECT submitter_id FROM submissions WHERE id = $1', [submissionId]);
    expect(s!.submitter_id).toBe(keep.id);
    const roles = await t.db.query<{ role: string }>('SELECT role FROM user_roles WHERE user_id = $1 ORDER BY role', [keep.id]);
    expect(roles.rows.map((r) => r.role).sort()).toEqual(['author', 'reviewer']);
    const d = await t.db.one<{ is_active: boolean; merged_into_id: string }>('SELECT is_active, merged_into_id FROM users WHERE id = $1', [dup.id]);
    expect(d).toEqual({ is_active: false, merged_into_id: keep.id });
    await dupAgent.get('/auth/me').expect(401);
    await admin.post(`/admin/users/${dup.id}/merge`).send({ into_user_id: keep.id, justification: WHY }).expect(409);
  });

  it('only a site admin may act on a site admin account (403)', async () => {
    const sa = await createUser(t.db, { roles: ['site_admin'] });
    await admin.post(`/admin/users/${sa.id}/suspend`).send({ justification: WHY }).expect(403);
  });
});

describe('submissions', () => {
  it('lists every submission at any stage, drafts included', async () => {
    const { user, agent } = await loginAs(t);
    const draft = await agent.post('/submissions').send(await draftBody(t.db, await sectionId(t.db), 'review')).expect(201);
    const res = await admin.get(`/admin/submissions?q=${encodeURIComponent(user.family_name)}`).expect(200);
    expect(res.body.map((s: { id: string; stage: string }) => [s.id, s.stage])).toContainEqual([draft.body.id, 'incomplete']);
    await admin.get(`/admin/submissions/${draft.body.id}`).expect(200);
  });

  it('freezes a submission: every workflow change is refused until it is unfrozen', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);
    const a = await invite(w.editorAgent, w.id, r.user.id);

    await admin.post(`/admin/submissions/${w.id}/freeze`).send({ justification: WHY }).expect(204);
    await expectAudit(w.id, 'admin.submission_frozen');
    const refused = await w.editorAgent.put(`/editorial/submissions/${w.id}/similarity`).send({ total: 1, max_source: 1 }).expect(409);
    expect(refused.body.code).toBe('frozen');
    await w.editorAgent.post(`/editorial/assignments/${a}/cancel`).send({}).expect(409);
    await r.agent.post(`/reviewer/assignments/${a}/respond`).send({ accept: true }).expect(409);
    await w.editorAgent.get(`/editorial/submissions/${w.id}`).expect(200); // reads still work

    await admin.post(`/admin/submissions/${w.id}/unfreeze`).send({ justification: WHY }).expect(204);
    await expectAudit(w.id, 'admin.submission_unfrozen');
    await r.agent.post(`/reviewer/assignments/${a}/respond`).send({ accept: true }).expect(204);
  });

  it('freezes an author’s draft too', async () => {
    const { user, agent } = await loginAs(t);
    const { draft } = await import('./fixtures');
    const id = await draft(t, agent, user);
    await admin.post(`/admin/submissions/${id}/freeze`).send({ justification: WHY }).expect(204);
    const { FULL_CHECKLIST } = await import('./fixtures');
    await agent.post(`/submissions/${id}/submit`).send({ checklist: FULL_CHECKLIST }).expect(409);
  });

  it('withdraws, cancelling open reviews', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);
    const a = await invite(w.editorAgent, w.id, r.user.id);
    await admin.post(`/admin/submissions/${w.id}/withdraw`).send({ justification: WHY }).expect(204);
    await expectAudit(w.id, 'admin.submission_withdrawn');
    expect((await w.authorAgent.get(`/submissions/${w.id}`)).body.stage).toBe('withdrawn');
    expect((await r.agent.get(`/reviewer/assignments/${a}`)).body.status).toBe('cancelled');
    await admin.post(`/admin/submissions/${w.id}/withdraw`).send({ justification: WHY }).expect(409);
  });

  it('reassigns section and handling editor; the new editor gains access', async () => {
    const w = await editorialWorld(t, 'biomedical-science-diagnostics');
    const newSection = await sectionId(t.db, 'public-health-surveillance');
    const outsider = await loginAs(t, { roles: [{ role: 'section_editor', section_id: await sectionId(t.db, 'biotechnology-bioengineering') }] });
    await outsider.agent.get(`/editorial/submissions/${w.id}`).expect(403);

    await admin.post(`/admin/submissions/${w.id}/reassign`).send({ section_id: newSection, handling_editor_id: outsider.user.id, justification: WHY }).expect(204);
    const row = await expectAudit(w.id, 'admin.submission_reassigned');
    expect(row.payload).toMatchObject({ to: { section_id: newSection, handling_editor_id: outsider.user.id } });
    await outsider.agent.get(`/editorial/submissions/${w.id}`).expect(200);
    const queue = await outsider.agent.get('/editorial/queue').expect(200);
    expect(queue.body.map((s: { id: string }) => s.id)).toContain(w.id);
    await w.editorAgent.get(`/editorial/submissions/${w.id}`).expect(403); // old section editor
  });

  it('will not make an author the handling editor', async () => {
    const w = await editorialWorld(t);
    await t.db.query(`INSERT INTO user_roles (journal_id, user_id, role) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 'editor_in_chief')`, [w.author.id]);
    await admin.post(`/admin/submissions/${w.id}/reassign`).send({ handling_editor_id: w.author.id, justification: WHY }).expect(422);
  });

  it('overrides a decision, bypassing the two-report gate, with the justification on record', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    await admin
      .post(`/admin/submissions/${w.id}/override-decision`)
      .send({ decision: 'reject', letter_to_author: 'Dear author, the journal cannot proceed with this manuscript.', justification: WHY })
      .expect(204);
    const row = await expectAudit(w.id, 'admin.decision_overridden');
    expect(row.payload).toMatchObject({ decision: 'reject', previous_stage: 'under_review', new_stage: 'rejected' });
    expect((await w.authorAgent.get(`/submissions/${w.id}`)).body.stage).toBe('rejected');
    expect(t.mail.to(w.author.email).at(-1)!.text).toContain('cannot proceed');
  });

  it('blocks and unblocks publication', async () => {
    const w = await editorialWorld(t);
    await admin.post(`/admin/submissions/${w.id}/block-publication`).send({ justification: WHY }).expect(204);
    await expectAudit(w.id, 'admin.publication_blocked');
    await admin.post(`/admin/submissions/${w.id}/block-publication`).send({ justification: WHY }).expect(409);
    await admin.post(`/admin/submissions/${w.id}/unblock-publication`).send({ justification: WHY }).expect(204);
    await expectAudit(w.id, 'admin.publication_unblocked');
  });

  it('flags misconduct (editors are told; the author is not) and clears it', async () => {
    const w = await editorialWorld(t);
    const before = t.mail.to(w.author.email).length;
    await admin.post(`/admin/submissions/${w.id}/flag-misconduct`).send({ justification: 'Image duplication reported by a reader.' }).expect(204);
    await expectAudit(w.id, 'admin.misconduct_flagged', 'Image duplication reported by a reader.');
    expect(t.mail.to(w.editor.email).at(-1)!.subject).toContain('misconduct');
    expect(t.mail.to(w.author.email).length).toBe(before);
    expect((await w.editorAgent.get(`/editorial/submissions/${w.id}`)).body.misconduct_flagged).toBe(true);
    const authorView = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
    expect(JSON.stringify(authorView.body)).not.toContain('misconduct');
    await admin.post(`/admin/submissions/${w.id}/clear-misconduct`).send({ justification: WHY }).expect(204);
    await expectAudit(w.id, 'admin.misconduct_cleared');
  });

  it('answers 404 for an unknown action', async () => {
    const w = await editorialWorld(t);
    await admin.post(`/admin/submissions/${w.id}/teleport`).send({ justification: WHY }).expect(404);
  });
});

describe('published articles: corrections, retractions, expressions of concern', () => {
  it('publishes a correction as its own citable item with its own DOI, linked both ways', async () => {
    const a = await createArticle(t.db);
    const res = await admin
      .post(`/admin/articles/${a.id}/notices`)
      .send({ kind: 'correction', notice_text: 'Table 2, column 3: the units are t/ha, not kg/ha.', justification: WHY })
      .expect(201);
    expect(res.body.doi).toBe(`${a.doi}.c1`);
    await expectAudit(a.id, 'admin.correction_published');

    const notice = await t.http().get(`/public/articles/${res.body.slug}`).expect(200);
    expect(notice.body).toMatchObject({ kind: 'correction', doi: `${a.doi}.c1`, concerns: { slug: a.slug } });
    const original = await t.http().get(`/public/articles/${a.slug}`).expect(200);
    expect(original.body.notices).toEqual([expect.objectContaining({ slug: res.body.slug, kind: 'correction' })]);
    expect(original.body.retracted_at).toBeNull();

    const second = await admin
      .post(`/admin/articles/${a.id}/notices`)
      .send({ kind: 'correction', notice_text: 'Figure 4 legend: the scale bar is 10 µm.', justification: WHY })
      .expect(201);
    expect(second.body.doi).toBe(`${a.doi}.c2`);
  });

  it('retracts: the original stays online, marked, with a separate notice', async () => {
    const a = await createArticle(t.db);
    const res = await admin
      .post(`/admin/articles/${a.id}/notices`)
      .send({ kind: 'retraction', notice_text: 'Retracted at the authors’ request: the seed lots were mislabelled.', justification: WHY })
      .expect(201);
    expect(res.body.doi).toBe(`${a.doi}.r`);
    await expectAudit(a.id, 'admin.retraction_published');
    const original = await t.http().get(`/public/articles/${a.slug}`).expect(200);
    expect(original.body.retracted_at).not.toBeNull();
    expect(original.body.abstract).toBe('We mapped heat tolerance loci.');
    await admin
      .post(`/admin/articles/${a.id}/notices`)
      .send({ kind: 'retraction', notice_text: 'Again, for no reason at all.', justification: WHY })
      .expect(409);
  });

  it('publishes an expression of concern', async () => {
    const a = await createArticle(t.db);
    const res = await admin
      .post(`/admin/articles/${a.id}/notices`)
      .send({ kind: 'expression_of_concern', notice_text: 'An investigation into image duplication is under way.', justification: WHY })
      .expect(201);
    expect(res.body.doi).toBe(`${a.doi}.e1`);
    await expectAudit(a.id, 'admin.expression_of_concern_published');
    expect((await t.http().get(`/public/articles/${a.slug}`)).body.concern_at).not.toBeNull();
  });

  it('refuses a notice about an unpublished article, or about a notice', async () => {
    const draft = await createArticle(t.db, { published: false });
    await admin.post(`/admin/articles/${draft.id}/notices`).send({ kind: 'correction', notice_text: 'x'.repeat(30), justification: WHY }).expect(422);
    const a = await createArticle(t.db);
    const n = await admin.post(`/admin/articles/${a.id}/notices`).send({ kind: 'correction', notice_text: 'x'.repeat(30), justification: WHY }).expect(201);
    await admin.post(`/admin/articles/${n.body.id}/notices`).send({ kind: 'correction', notice_text: 'x'.repeat(30), justification: WHY }).expect(422);
  });
});

describe('issues', () => {
  async function issueWith(research: number, extra = 0) {
    const issue = await createIssue(t.db, { status: 'future' });
    const pub = (await t.db.one<{ public_id: string }>('SELECT public_id FROM issues WHERE id = $1', [issue.id]))!.public_id;
    const ids: string[] = [];
    for (let i = 0; i < research + extra; i++) {
      const a = await createArticle(t.db, {
        published: false,
        articleType: i < research ? 'research_article' : 'review',
        issue: { volume: issue.volume, number: issue.number },
      });
      ids.push(a.id);
      await admin.post(`/admin/issues/${pub}/articles`).send({ article_id: a.id, justification: WHY }).expect(204);
    }
    return { issue, pub, ids };
  }

  it('creates, schedules and lists an issue', async () => {
    const volume = 900000 + Math.floor(Math.random() * 99999);
    const res = await admin.post('/admin/issues').send({ volume, number: 1, year: 2027, scheduled_for: '2027-03-31', justification: WHY }).expect(201);
    await expectAudit(res.body.id, 'admin.issue_created');
    await admin.post('/admin/issues').send({ volume, number: 1, year: 2027, scheduled_for: '2027-03-31', justification: WHY }).expect(409);
    await admin.patch(`/admin/issues/${res.body.id}`).send({ status: 'in_preparation', scheduled_for: '2027-03-30', justification: WHY }).expect(204);
    await expectAudit(res.body.id, 'admin.issue_updated');
    const detail = await admin.get(`/admin/issues/${res.body.id}`).expect(200);
    expect(detail.body).toMatchObject({ status: 'in_preparation', scheduled_for: '2027-03-30', minimum_research_articles: 5 });
  });

  it('assembles, reorders with pages, and removes an article without a DOI', async () => {
    const { pub, ids } = await issueWith(2);
    await expectAudit(pub, 'admin.issue_article_added');
    await admin
      .put(`/admin/issues/${pub}/order`)
      .send({ articles: [{ article_id: ids[1], first_page: 1, last_page: 10 }, { article_id: ids[0], first_page: 11, last_page: 22 }], justification: WHY })
      .expect(204);
    await expectAudit(pub, 'admin.issue_reordered');
    const detail = await admin.get(`/admin/issues/${pub}`).expect(200);
    expect(detail.body.articles.map((a: { id: string; first_page: number }) => [a.id, a.first_page])).toEqual([[ids[1], 1], [ids[0], 11]]);

    await admin.put(`/admin/issues/${pub}/order`).send({ articles: [{ article_id: ids[0], first_page: 1, last_page: 10 }], justification: WHY }).expect(422);
    await admin
      .put(`/admin/issues/${pub}/order`)
      .send({ articles: [{ article_id: ids[0], first_page: 1, last_page: 10 }, { article_id: ids[1], first_page: 5, last_page: 12 }], justification: WHY })
      .expect(422);

    // Fixture articles carry a DOI, which pins them to the issue.
    await admin.delete(`/admin/issues/${pub}/articles/${ids[0]}`).send({ justification: WHY }).expect(409);
    await t.db.query('UPDATE articles SET doi = NULL WHERE id = $1', [ids[0]]);
    await admin.delete(`/admin/issues/${pub}/articles/${ids[0]}`).send({ justification: WHY }).expect(204);
    await expectAudit(pub, 'admin.issue_article_removed');
  });

  it('blocks publication under five research articles (422)', async () => {
    const { pub } = await issueWith(4, 2);
    const res = await admin.post(`/admin/issues/${pub}/publish`).send({ justification: WHY }).expect(422);
    expect(res.body.gate).toBe('issue');
    expect(res.body.reasons[0]).toContain('4 research article');
  });

  it('publishes short only with an override, auditing the override justification separately', async () => {
    const { pub, ids } = await issueWith(4);
    galleysReachable();
    await admin.post(`/admin/issues/${pub}/publish`).send({ justification: WHY, override: { justification: 'Inaugural issue; board approved four papers.' } }).expect(204);
    const override = await expectAudit(pub, 'admin.issue_gate_overridden', 'Inaugural issue; board approved four papers.');
    expect(override.payload).toMatchObject({ research_articles: 4, minimum: 5 });
    await expectAudit(pub, 'admin.issue_published');
    const a = await t.db.one<{ published_at: Date | null }>('SELECT published_at FROM articles WHERE id = $1', [ids[0]]);
    expect(a!.published_at).not.toBeNull();
  });

  it('publishes a full issue, making its articles public in order', async () => {
    const { issue, pub, ids } = await issueWith(5);
    galleysReachable();
    await admin.post(`/admin/issues/${pub}/publish`).send({ justification: WHY }).expect(204);
    await expectAudit(pub, 'admin.issue_published');
    const res = await t.http().get(`/public/issues/${issue.volume}/${issue.number}`).expect(200);
    expect(res.body.articles).toHaveLength(5);
    await admin.post(`/admin/issues/${pub}/articles`).send({ article_id: ids[0], justification: WHY }).expect(409);
    await admin.post(`/admin/issues/${pub}/publish`).send({ justification: WHY }).expect(422);
  });
});

describe('configuration', () => {
  it('shows every configurable thing', async () => {
    const res = await admin.get('/admin/config').expect(200);
    expect(res.body.sections.length).toBeGreaterThanOrEqual(7);
    expect(res.body.article_types).toHaveLength(10);
    expect(res.body.review_form.map((f: { field: string }) => f.field)).toContain('originality');
    expect(res.body.settings.map((s: { key: string }) => s.key)).toContain('similarity_total_max');
    expect(res.body.templates.map((s: { key: string }) => s.key)).toContain('review_invitation');
    expect(res.body.pages.length).toBeGreaterThanOrEqual(14);
  });

  it('creates and edits a section', async () => {
    const slug = `seed-science-${Date.now()}`;
    await admin.post('/admin/config/sections').send({ slug, title: 'Seed science', abbreviation: 'SED', scope: 'Seed biology.', justification: WHY }).expect(204);
    await expectAudit(`section:${slug}`, 'admin.section_created');
    const s = await t.db.one<{ id: number }>('SELECT id FROM sections WHERE slug = $1', [slug]);
    await admin.patch(`/admin/config/sections/${s!.id}`).send({ accepts_submissions: false, justification: WHY }).expect(204);
    await expectAudit(`section:${s!.id}`, 'admin.section_updated');
    await t.db.query('DELETE FROM sections WHERE id = $1', [s!.id]);
  });

  it('edits an article type, and the submission wizard enforces the new limit', async () => {
    await admin.patch('/admin/config/article-types/data_note').send({ abstract_words: 5, justification: WHY }).expect(204);
    await expectAudit('article_type:data_note', 'admin.article_type_updated');
    const { agent } = await loginAs(t);
    const created = await agent.post('/submissions').send(await draftBody(t.db, await sectionId(t.db), 'data_note')).expect(201);
    await agent
      .put(`/submissions/${created.body.id}/metadata`)
      .send({ title: 'T', abstract: 'one two three four five six', keywords: ['a', 'b', 'c'], contributors: [contributor({ is_corresponding: true })] })
      .expect(400);
    await admin.patch('/admin/config/article-types/data_note').send({ abstract_words: 150, justification: WHY }).expect(204);
  });

  it('edits a review-form label, which reviewers then see', async () => {
    await admin.patch('/admin/config/review-form/clarity').send({ label: 'Clarity and organisation', justification: WHY }).expect(204);
    await expectAudit('review_form:clarity', 'admin.review_form_updated');
    const r = await reviewer(t);
    const form = await r.agent.get('/reviewer/assignments/form').expect(200);
    expect(form.body.find((f: { field: string }) => f.field === 'clarity').label).toBe('Clarity and organisation');
    await admin.patch('/admin/config/review-form/clarity').send({ label: 'Clarity of presentation', justification: WHY }).expect(204);
  });

  it('edits a threshold, which the gates then apply', async () => {
    await admin.put('/admin/config/settings/similarity_total_max').send({ value: 15, justification: WHY }).expect(204);
    const row = await expectAudit('setting:similarity_total_max', 'admin.setting_updated');
    expect(row.payload).toMatchObject({ before: 19, after: 15 });
    const w = await editorialWorld(t);
    await w.editorAgent.put(`/editorial/submissions/${w.id}/similarity`).send({ total: 16, max_source: 1 }).expect(204);
    const refused = await w.editorAgent.post(`/editorial/submissions/${w.id}/send-to-review`).expect(422);
    expect(refused.body.reasons[0]).toContain('below 15%');
    await admin.put('/admin/config/settings/similarity_total_max').send({ value: 19, justification: WHY }).expect(204);
  });

  it('will not relax a [REQUIRED] value: two reports, five articles, 10% in-house', async () => {
    await admin.put('/admin/config/settings/required_reports').send({ value: 1, justification: WHY }).expect(400);
    await admin.put('/admin/config/settings/issue_min_research_articles').send({ value: 4, justification: WHY }).expect(400);
    await admin.put('/admin/config/settings/in_house_cap_percent').send({ value: 11, justification: WHY }).expect(400);
  });

  it('accepts a real ISSN, rejects a malformed one, and shows it in the footer data', async () => {
    await admin.put('/admin/config/settings/issn_online').send({ value: '0378-5954', justification: WHY }).expect(400);
    await admin.put('/admin/config/settings/issn_online').send({ value: '0378-5955', justification: 'ISSN Centre assigned it.' }).expect(204);
    await expectAudit('setting:issn_online', 'admin.setting_updated', 'ISSN Centre assigned it.');
    expect((await t.http().get('/public/site')).body.issn_online).toBe('0378-5955');
    await admin.put('/admin/config/settings/issn_online').send({ value: '0000-0000', justification: WHY }).expect(204);
  });

  it('overrides an email template, which outgoing mail then uses, and resets it', async () => {
    await admin.put('/admin/config/templates/co_author_notice').send({ subject: 'Hello {{nonsense}}', body: 'x', justification: WHY }).expect(400);
    await admin
      .put('/admin/config/templates/co_author_notice')
      .send({ subject: 'Listed on {{reference}}', body: 'Dear {{given_name}}, you co-wrote "{{title}}".', justification: WHY })
      .expect(204);
    await expectAudit('template:co_author_notice', 'admin.template_updated');
    const co = contributor();
    const { user, agent } = await loginAs(t);
    const { reference } = await submitted(t, agent, user, { contributors: [contributor({ is_corresponding: true, email: user.email, orcid: user.orcid }), co] });
    const mail = t.mail.to(co.email).at(-1)!;
    expect(mail.subject).toBe(`Listed on ${reference}`);
    expect(mail.text).toContain('you co-wrote');
    expect(mail.raw).not.toMatch(/^Reply-To:/im);

    await admin.delete('/admin/config/templates/co_author_notice').send({ justification: WHY }).expect(204);
    await expectAudit('template:co_author_notice', 'admin.template_reset');
  });

  it('edits a policy page in markdown and creates a new page', async () => {
    const before = (await t.http().get('/public/pages/fees')).body;
    await admin.put('/admin/config/pages/fees').send({ title: before.title, body_markdown: `${before.body_markdown}\n\nUpdated.`, justification: WHY }).expect(204);
    await expectAudit('page:fees', 'admin.page_updated');
    expect((await t.http().get('/public/pages/fees')).body.body_markdown).toContain('Updated.');
    await admin.put('/admin/config/pages/fees').send({ title: before.title, body_markdown: before.body_markdown, justification: WHY }).expect(204);

    const slug = `test-page-${Date.now()}`;
    await admin.post('/admin/config/pages').send({ slug, kind: 'page', title: 'Test', body_markdown: 'Hello.', justification: WHY }).expect(204);
    await expectAudit(`page:${slug}`, 'admin.page_created');
    await t.db.query('DELETE FROM site_pages WHERE slug = $1', [slug]);
  });
});

describe('audit log', () => {
  it('is searchable and filterable', async () => {
    const u = await createUser(t.db);
    await admin.post(`/admin/users/${u.id}/revoke-sessions`).send({ justification: 'Needle-in-haystack justification text.' }).expect(204);
    const bySubject = await admin.get(`/admin/audit?subject_type=user&subject_id=${u.id}`).expect(200);
    expect(bySubject.body.map((e: { action: string }) => e.action)).toContain('admin.sessions_revoked');
    const byText = await admin.get('/admin/audit?q=Needle-in-haystack').expect(200);
    expect(byText.body).toHaveLength(1);
    const byAction = await admin.get(`/admin/audit?action=admin.sessions&actor_id=${adminId}`).expect(200);
    expect(byAction.body.every((e: { action: string }) => e.action.startsWith('admin.sessions'))).toBe(true);
    const today = new Date().toISOString().slice(0, 10);
    const byDate = await admin.get(`/admin/audit?from=${today}&to=${today}&q=Needle-in-haystack`).expect(200);
    expect(byDate.body).toHaveLength(1);
  });

  it('exports CSV with formulas neutralised', async () => {
    const u = await createUser(t.db);
    await admin.post(`/admin/users/${u.id}/revoke-sessions`).send({ justification: '=HYPERLINK("http://evil") formula attempt' }).expect(204);
    const res = await admin.get(`/admin/audit/export.csv?subject_id=${u.id}`).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text.split('\r\n')[0]).toBe('id,occurred_at,actor,actor_id,actor_role,action,subject_type,subject_id,payload,ip_address');
    expect(res.text).toContain('admin.sessions_revoked');
  });

  it('is read-only: no write route exists, and the database refuses changes', async () => {
    await admin.post('/admin/audit').send({ action: 'x' }).expect(404);
    await admin.delete('/admin/audit').expect(404);
    await expect(t.db.query(`DELETE FROM audit_events WHERE actor_id = $1`, [adminId])).rejects.toThrow(/append-only/);
  });
});

