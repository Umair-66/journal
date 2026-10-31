import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contributor, editorialWorld, invite, reviewed, reviewer, sendToReview, submitted } from './fixtures';
import { createTestApp, createUser, login, loginAs, sectionId, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

describe('role dashboards', () => {
  it('lists the dashboards a user can open — one per role held', async () => {
    const { agent } = await loginAs(t, { roles: ['author', 'reviewer', { role: 'section_editor', section_id: await sectionId(t.db) }] });
    const res = await agent.get('/journal/roles').expect(200);
    expect(res.body).toEqual(['author', 'reviewer', 'section_editor']);
  });

  it('answers 403 for a dashboard of a role the user does not hold', async () => {
    const { agent } = await loginAs(t, { roles: ['author'] });
    await agent.get('/journal/dashboard/reviewer').expect(403);
    await agent.get('/journal/dashboard/section_editor').expect(403);
    await agent.get('/journal/dashboard/editor_in_chief').expect(403);
    await agent.get('/journal/dashboard/journal_manager').expect(403);
    await agent.get('/journal/dashboard/copyeditor').expect(403);
    await agent.get('/journal/dashboard/nonsense').expect(400);
  });

  it('answers 401 without a session', async () => {
    await t.http().get('/journal/dashboard/author').expect(401);
  });

  it('author: own submissions only, with those needing action', async () => {
    const w = await reviewed(t);
    await w.editorAgent.post(`/editorial/submissions/${w.id}/decisions`).send({ decision: 'minor_revision', letter_to_author: 'Please revise as the reviewers suggest.' }).expect(204);
    const res = await w.authorAgent.get('/journal/dashboard/author').expect(200);
    expect(res.body.submissions.map((s: { id: string }) => s.id)).toEqual([w.id]);
    expect(res.body.needs_action.map((s: { id: string }) => s.id)).toEqual([w.id]);
    expect(res.body.counts).toEqual({ revision_requested: 1 });

    const other = await loginAs(t);
    const empty = await other.agent.get('/journal/dashboard/author').expect(200);
    expect(empty.body.submissions).toEqual([]);
  });

  it('reviewer: own assignments with due dates, open first', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);
    const a = await invite(w.editorAgent, w.id, r.user.id);
    const res = await r.agent.get('/journal/dashboard/reviewer').expect(200);
    expect(res.body.open.map((x: { id: string }) => x.id)).toEqual([a]);
    expect(res.body.open[0].response_due).toBeTruthy();
    expect(res.body.counts).toMatchObject({ invited: 1, in_hand: 1, overdue: 0 });
    expect(JSON.stringify(res.body)).not.toContain(w.author.family_name);
  });

  it('section editor: own section only, with what needs attention', async () => {
    const w = await editorialWorld(t, 'microbiology-infectious-diseases');
    const elsewhere = await editorialWorld(t, 'biomedical-science-diagnostics');
    const res = await w.editorAgent.get('/journal/dashboard/section_editor').expect(200);
    const ids = res.body.attention.map((a: { id: string }) => a.id);
    expect(ids).toContain(w.id);
    expect(ids).not.toContain(elsewhere.id);
    expect(res.body.attention.find((a: { id: string }) => a.id === w.id).reason).toBe('Awaiting screening');
    expect(res.body.stage_counts.every((c: { section: string }) => c.section === 'Microbiology and Infectious Diseases')).toBe(true);
    expect(res.body.upcoming_issues).toBeUndefined();
  });

  it('section editor: flags a submission whose reports are in', async () => {
    const w = await reviewed(t);
    const res = await w.editorAgent.get('/journal/dashboard/section_editor').expect(200);
    expect(res.body.attention.find((a: { id: string }) => a.id === w.id).reason).toBe('Reports in: ready for a decision');
  });

  it('EiC: everything, with stage counts, issues and the in-house share — but never their own paper', async () => {
    const eicUser = await createUser(t.db, { roles: ['editor_in_chief', 'author'], mfa: true });
    const eic = await login(t, eicUser);
    const a = await editorialWorld(t, 'biomedical-science-diagnostics');
    const b = await editorialWorld(t, 'public-health-surveillance');
    const own = await submitted(t, eic, eicUser, {
      contributors: [contributor({ is_corresponding: true, orcid: eicUser.orcid, email: eicUser.email })],
    });

    const res = await eic.get('/journal/dashboard/editor_in_chief').expect(200);
    const ids = res.body.attention.map((x: { id: string }) => x.id);
    expect(ids).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(ids).not.toContain(own.id);
    expect(res.body.totals.submitted).toBeGreaterThanOrEqual(2);
    expect(res.body.in_house).toMatchObject({ cap_percent: 10 });
    expect(Array.isArray(res.body.upcoming_issues)).toBe(true);
  });
});
