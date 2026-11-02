import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { makeDocx } from './docx';
import { contributor, editorialWorld, invite, reviewer, sendToReview, submitted } from './fixtures';
import { auditActions, createTestApp, createUser, draftBody, login, loginAs, sectionId, type TestApp } from './helpers';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

const DAY = 24 * 60 * 60 * 1000;

describe('screening queue', () => {
  it('shows a section editor their own section only; the EiC sees every section', async () => {
    const w = await editorialWorld(t, 'microbiology-infectious-diseases');
    const other = await loginAs(t, {
      roles: [{ role: 'section_editor', section_id: await sectionId(t.db, 'biomedical-science-diagnostics') }],
    });
    const eic = await loginAs(t, { roles: ['editor_in_chief'] });

    const mine = await w.editorAgent.get('/editorial/queue').expect(200);
    expect(mine.body.map((s: { id: string }) => s.id)).toContain(w.id);
    const theirs = await other.agent.get('/editorial/queue').expect(200);
    expect(theirs.body.map((s: { id: string }) => s.id)).not.toContain(w.id);
    const all = await eic.agent.get('/editorial/queue').expect(200);
    expect(all.body.map((s: { id: string }) => s.id)).toContain(w.id);
  });

  it('lists under-review submissions in the review view', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const res = await w.editorAgent.get('/editorial/queue?view=review').expect(200);
    expect(res.body.map((s: { id: string }) => s.id)).toContain(w.id);
  });

  it('answers 403 to an author on the editorial routes', async () => {
    const { agent } = await loginAs(t);
    await agent.get('/editorial/queue').expect(403);
  });
});

describe('section guard', () => {
  it('answers 403 when a section editor reaches into another section, on every route', async () => {
    const w = await editorialWorld(t, 'public-health-surveillance');
    const outsider = await loginAs(t, {
      roles: [{ role: 'section_editor', section_id: await sectionId(t.db, 'biotechnology-bioengineering') }],
    });
    const r = await reviewer(t);
    const base = `/editorial/submissions/${w.id}`;
    const fileId = (await w.editorAgent.get(base)).body.files[0].id;

    await outsider.agent.get(base).expect(403);
    await outsider.agent.put(`${base}/similarity`).send({ total: 1, max_source: 1 }).expect(403);
    await outsider.agent.post(`${base}/send-to-review`).expect(403);
    await outsider.agent.post(`${base}/desk-reject`).send({ letter_to_author: 'x'.repeat(30) }).expect(403);
    await outsider.agent.get(`${base}/files/${fileId}/url`).expect(403);
    await outsider.agent.get(`${base}/reviewers`).expect(403);
    await outsider.agent.post(`${base}/assignments`).send({ reviewer_id: r.user.id }).expect(403);

    await sendToReview(w.editorAgent, w.id);
    const assignment = await invite(w.editorAgent, w.id, r.user.id);
    await outsider.agent.post(`/editorial/assignments/${assignment}/cancel`).send({}).expect(403);
    await outsider.agent.post(`/editorial/assignments/${assignment}/unresponsive`).send({}).expect(403);
  });

  it('answers 403 when an editor opens a submission they co-authored (in-house)', async () => {
    const section = await sectionId(t.db, 'molecular-biology-genetics');
    const editor = await createUser(t.db, { roles: [{ role: 'section_editor', section_id: section }], mfa: true });
    const author = await loginAs(t);
    const { id } = await submitted(t, author.agent, author.user, {
      section: 'molecular-biology-genetics',
      contributors: [contributor({ is_corresponding: true }), contributor({ orcid: editor.orcid })],
    });
    const agent = await login(t, editor);
    await agent.get(`/editorial/submissions/${id}`).expect(403);
    const queue = await agent.get('/editorial/queue').expect(200);
    expect(queue.body.map((s: { id: string }) => s.id)).not.toContain(id);
  });

  it('does not show editors a draft the author has not submitted', async () => {
    const eic = await loginAs(t, { roles: ['editor_in_chief'] });
    const author = await loginAs(t);
    const created = await author.agent
      .post('/submissions')
      .send(await draftBody(t.db, await sectionId(t.db), 'review'))
      .expect(201);
    await eic.agent.get(`/editorial/submissions/${created.body.id}`).expect(403);
  });
});

describe('similarity and sending to review', () => {
  it('records the manual similarity check, moving the submission into screening', async () => {
    const w = await editorialWorld(t);
    await w.editorAgent.put(`/editorial/submissions/${w.id}/similarity`).send({ total: 12.5, max_source: 3 }).expect(204);
    const view = await w.editorAgent.get(`/editorial/submissions/${w.id}`).expect(200);
    expect(view.body.stage).toBe('screening');
    expect(view.body.similarity).toMatchObject({ total: 12.5, max_source: 3 });
    expect(await auditActions(t.db, w.id)).toContain('screening.similarity_recorded');
  });

  it('blocks the move to review over the threshold (422), and allows it under', async () => {
    const w = await editorialWorld(t);
    const base = `/editorial/submissions/${w.id}`;
    await w.editorAgent.post(`${base}/send-to-review`).expect(422);
    await w.editorAgent.put(`${base}/similarity`).send({ total: 19, max_source: 2 }).expect(204);
    const over = await w.editorAgent.post(`${base}/send-to-review`).expect(422);
    expect(over.body.gate).toBe('send_to_review');
    await w.editorAgent.put(`${base}/similarity`).send({ total: 15, max_source: 6 }).expect(204);
    await w.editorAgent.post(`${base}/send-to-review`).expect(422);
    await w.editorAgent.put(`${base}/similarity`).send({ total: 15, max_source: 5 }).expect(204);
    await w.editorAgent.post(`${base}/send-to-review`).expect(204);
    expect((await w.editorAgent.get(base)).body.stage).toBe('under_review');
  });

  it('blocks review until an unscrubbable manuscript is cleared by an editor', async () => {
    // The scrubber gate is a double-blind rule (D-263); the journal default is
    // single-anonymised (R3), so this test chooses double-blind.
    await t.db.query(`UPDATE journal_settings SET value = '"double_blind"' WHERE key = 'review_model'`);
    onTestFinished(() => t.db.query(`UPDATE journal_settings SET value = '"single_anonymised"' WHERE key = 'review_model'`).then(() => undefined));
    const section = await sectionId(t.db, 'molecular-biology-genetics');
    const editorUser = await createUser(t.db, { roles: [{ role: 'section_editor', section_id: section }], mfa: true });
    const editor = await login(t, editorUser);
    const author = await loginAs(t);
    const created = await author.agent
      .post('/submissions')
      .send(await draftBody(t.db, section, 'research_article'))
      .expect(201);
    const id = created.body.id;
    await author.agent
      .put(`/submissions/${id}/metadata`)
      .send({ title: 'T', abstract: 'A', keywords: ['a', 'b', 'c'], contributors: [contributor({ is_corresponding: true })] })
      .expect(204);
    await author.agent
      .post(`/submissions/${id}/files`)
      .field('kind', 'manuscript_anonymised')
      .attach('file', await makeDocx({ trackedChanges: true }), 'm.docx')
      .expect(201);
    await author.agent
      .post(`/submissions/${id}/files`)
      .field('kind', 'title_page')
      .attach('file', await makeDocx(), 't.docx')
      .expect(201);
    const { DECLARATIONS, FULL_CHECKLIST } = await import('./fixtures');
    await author.agent.put(`/submissions/${id}/declarations`).send(DECLARATIONS).expect(204);
    await author.agent.post(`/submissions/${id}/submit`).send({ checklist: FULL_CHECKLIST }).expect(200);

    await editor.put(`/editorial/submissions/${id}/similarity`).send({ total: 5, max_source: 1 }).expect(204);
    const refused = await editor.post(`/editorial/submissions/${id}/send-to-review`).expect(422);
    expect(refused.body.reasons[0]).toContain('cleared for reviewers');

    const files = (await editor.get(`/editorial/submissions/${id}`)).body.files;
    const manuscript = files.find((f: { kind: string }) => f.kind === 'manuscript_anonymised');
    const titlePage = files.find((f: { kind: string }) => f.kind === 'title_page');
    expect(manuscript.scrub_report.residual_risks).toEqual(['tracked changes carry author names']);

    await editor
      .post(`/editorial/submissions/${id}/files/${titlePage.id}/clear`)
      .send({ note: 'checked' })
      .expect(409);
    await editor
      .post(`/editorial/submissions/${id}/files/${manuscript.id}/clear`)
      .send({ note: 'Opened in Word; tracked change by author accepted on our copy is anonymous.' })
      .expect(204);
    await editor.post(`/editorial/submissions/${id}/send-to-review`).expect(204);
    expect(await auditActions(t.db, id)).toContain('file.cleared_for_review');
  });
});

describe('desk reject', () => {
  it('offers a letter template, records the decision, closes the submission and writes to the author', async () => {
    const w = await editorialWorld(t);
    const view = await w.editorAgent.get(`/editorial/submissions/${w.id}`).expect(200);
    expect(view.body.templates.desk_reject).toContain(w.reference);

    const letter = view.body.templates.desk_reject.replace(/\[State the reason[^\]]*\]/, 'It is outside the journal’s scope.');
    await w.editorAgent.post(`/editorial/submissions/${w.id}/desk-reject`).send({ letter_to_author: letter }).expect(204);

    const author = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
    expect(author.body.stage).toBe('desk_rejected');
    expect(author.body.decisions).toEqual([
      expect.objectContaining({ decision: 'desk_reject', letter_to_author: letter, round_number: 1 }),
    ]);
    const mail = t.mail.to(w.author.email).at(-1)!;
    expect(mail.subject).toBe(`Decision on ${w.reference}`);
    expect(mail.text).toContain('outside the journal');

    const row = await t.db.one<{ first_decision_at: Date | null; closed_at: Date | null }>(
      'SELECT first_decision_at, closed_at FROM submissions WHERE id = $1',
      [w.id],
    );
    expect(row!.first_decision_at).not.toBeNull();
    expect(row!.closed_at).not.toBeNull();
    expect(await auditActions(t.db, w.id)).toContain('decision.desk_reject');
  });

  it('refuses once the submission is under review (422)', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/desk-reject`)
      .send({ letter_to_author: 'Not for us, thank you for submitting.' })
      .expect(422);
  });
});

describe('reviewer search', () => {
  it('finds reviewers by interest, affiliation and country, with their load', async () => {
    const w = await editorialWorld(t);
    const tag = `salinity-${Date.now()}`;
    const busy = await reviewer(t, { reviewing_interests: [tag], country: 'GB', affiliation: 'Rothamsted Research' });
    const idle = await reviewer(t, { reviewing_interests: [tag], country: 'GB', affiliation: 'John Innes Centre' });
    await reviewer(t, { reviewing_interests: ['entomology'] });

    // Give `busy` an open review elsewhere.
    const other = await editorialWorld(t);
    await sendToReview(other.editorAgent, other.id);
    await invite(other.editorAgent, other.id, busy.user.id);

    const res = await w.editorAgent.get(`/editorial/submissions/${w.id}/reviewers?q=${tag}`).expect(200);
    expect(res.body.map((r: { id: string }) => r.id)).toEqual([idle.user.id, busy.user.id]);
    expect(res.body[1].active_load).toBe(1);

    const byPlace = await w.editorAgent
      .get(`/editorial/submissions/${w.id}/reviewers?q=${tag}&affiliation=innes&country=gb`)
      .expect(200);
    expect(byPlace.body.map((r: { id: string }) => r.id)).toEqual([idle.user.id]);
  });

  it('flags conflicted reviewers and lists them last', async () => {
    const w = await editorialWorld(t);
    const tag = `stomata-${Date.now()}`;
    const conflicted = await reviewer(t, { reviewing_interests: [tag], affiliation: w.author.affiliation.toUpperCase() });
    const clean = await reviewer(t, { reviewing_interests: [tag] });
    const res = await w.editorAgent.get(`/editorial/submissions/${w.id}/reviewers?q=${tag}`).expect(200);
    expect(res.body.map((r: { id: string }) => r.id)).toEqual([clean.user.id, conflicted.user.id]);
    expect(res.body[1].conflicts[0]).toContain('same institution');
  });
});

describe('conflict of interest on assignment', () => {
  it('blocks a reviewer from the same institution as any author', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t, { affiliation: ` ${w.author.affiliation.toLowerCase()}. ` });
    const res = await w.editorAgent
      .post(`/editorial/submissions/${w.id}/assignments`)
      .send({ reviewer_id: r.user.id })
      .expect(422);
    expect(res.body.gate).toBe('conflict_of_interest');
    expect(res.body.reasons[0]).toContain('same institution');
  });

  it('blocks a reviewer who co-authored with an author in the last three years', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);

    // An earlier paper by the same author, with the reviewer as co-author.
    const earlier = await submitted(t, w.authorAgent, w.author, {
      contributors: [
        contributor({ is_corresponding: true, orcid: w.author.orcid, email: w.author.email }),
        contributor({ orcid: r.user.orcid, email: r.user.email }),
      ],
    });
    const res = await w.editorAgent
      .post(`/editorial/submissions/${w.id}/assignments`)
      .send({ reviewer_id: r.user.id })
      .expect(422);
    expect(res.body.reasons[0]).toContain(`co-authored ${earlier.reference}`);

    // Four years ago is outside the window.
    await t.db.query(`UPDATE submissions SET submitted_at = now() - interval '4 years' WHERE id = $1`, [earlier.id]);
    await invite(w.editorAgent, w.id, r.user.id);
  });

  it('blocks an author of the manuscript, and anyone without the reviewer role', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    await t.db.query(`INSERT INTO user_roles (journal_id, user_id, role) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 'reviewer')`, [w.author.id]);
    const self = await w.editorAgent
      .post(`/editorial/submissions/${w.id}/assignments`)
      .send({ reviewer_id: w.author.id })
      .expect(422);
    expect(self.body.reasons.join(' ')).toContain('is an author');

    const plain = await createUser(t.db);
    await w.editorAgent.post(`/editorial/submissions/${w.id}/assignments`).send({ reviewer_id: plain.id }).expect(422);
  });
});

describe('invitations', () => {
  it('invites by email with a link to the review, due in 7 days, audited', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);
    const id = await invite(w.editorAgent, w.id, r.user.id);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const mail = t.mail.to(r.user.email).at(-1)!;
    expect(mail.subject).toContain('Invitation to review');
    expect(mail.text).toContain(`/reviews/${id}`);
    expect(mail.text).not.toContain(w.author.family_name);

    const row = await t.db.one<{ days: number }>(
      `SELECT extract(epoch FROM response_due - invited_at) / 86400 AS days FROM review_assignments WHERE public_id = $1`,
      [id],
    );
    expect(Number(row!.days)).toBeCloseTo(7, 3);
    expect(await auditActions(t.db, w.id)).toContain('review.invited');

    await w.editorAgent.post(`/editorial/submissions/${w.id}/assignments`).send({ reviewer_id: r.user.id }).expect(409);
  });

  it('refuses to invite before the submission is sent to review (422)', async () => {
    const w = await editorialWorld(t);
    const r = await reviewer(t);
    await w.editorAgent.post(`/editorial/submissions/${w.id}/assignments`).send({ reviewer_id: r.user.id }).expect(422);
  });

  it('lets the reviewer accept, starting a 21-day review, and tells the editor', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);
    const id = await invite(w.editorAgent, w.id, r.user.id);

    await r.agent.post(`/reviewer/assignments/${id}/respond`).send({ accept: true }).expect(204);
    const view = await r.agent.get(`/reviewer/assignments/${id}`).expect(200);
    expect(view.body.status).toBe('accepted');
    const days = (Date.parse(view.body.review_due) - Date.parse(view.body.responded_at)) / DAY;
    expect(days).toBeCloseTo(21, 3);
    expect(t.mail.to(w.editor.email).at(-1)!.subject).toContain('Reviewer accepted');
    await r.agent.post(`/reviewer/assignments/${id}/respond`).send({ accept: true }).expect(409);
  });

  it('lets the reviewer decline with a reason', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);
    const id = await invite(w.editorAgent, w.id, r.user.id);
    await r.agent.post(`/reviewer/assignments/${id}/respond`).send({ accept: false }).expect(400);
    await r.agent
      .post(`/reviewer/assignments/${id}/respond`)
      .send({ accept: false, decline_reason: 'Travelling for fieldwork' })
      .expect(204);
    expect(await auditActions(t.db, w.id)).toContain('review.declined');
  });
});

describe('reviewer guard', () => {
  it('answers 403 when a reviewer reaches an assignment that is not theirs', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const invited = await reviewer(t);
    const stranger = await reviewer(t);
    const id = await invite(w.editorAgent, w.id, invited.user.id);

    await stranger.agent.get(`/reviewer/assignments/${id}`).expect(403);
    await stranger.agent.post(`/reviewer/assignments/${id}/respond`).send({ accept: true }).expect(403);
    const list = await stranger.agent.get('/reviewer/assignments').expect(200);
    expect(list.body).toEqual([]);
  });

  it('answers 403 to someone without the reviewer role', async () => {
    const { agent } = await loginAs(t);
    await agent.get('/reviewer/assignments').expect(403);
  });
});

describe('replacement', () => {
  it('marks an unresponsive reviewer, invites a replacement, and keeps both in the record', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const first = await reviewer(t);
    const second = await reviewer(t);
    const a1 = await invite(w.editorAgent, w.id, first.user.id);

    await w.editorAgent.post(`/editorial/assignments/${a1}/unresponsive`).send({ reason: 'No reply after 10 days' }).expect(204);
    await w.editorAgent.post(`/editorial/assignments/${a1}/unresponsive`).send({}).expect(409);
    await first.agent.post(`/reviewer/assignments/${a1}/respond`).send({ accept: true }).expect(409);
    const a2 = await invite(w.editorAgent, w.id, second.user.id);

    const view = await w.editorAgent.get(`/editorial/submissions/${w.id}`).expect(200);
    expect(view.body.assignments.map((a: { id: string; status: string }) => [a.id, a.status])).toEqual([
      [a1, 'unresponsive'],
      [a2, 'invited'],
    ]);
    expect(view.body.assignments[0].closed_reason).toBe('No reply after 10 days');
    expect(await auditActions(t.db, w.id)).toEqual(
      expect.arrayContaining(['review.marked_unresponsive', 'review.invited']),
    );
  });

  it('cancels an accepted review and tells the reviewer', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);
    const id = await invite(w.editorAgent, w.id, r.user.id);
    await r.agent.post(`/reviewer/assignments/${id}/respond`).send({ accept: true }).expect(204);
    await w.editorAgent.post(`/editorial/assignments/${id}/cancel`).send({}).expect(204);
    expect(t.mail.to(r.user.email).at(-1)!.subject).toBe('Review no longer needed');
    expect((await r.agent.get(`/reviewer/assignments/${id}`)).body.status).toBe('cancelled');
  });
});

describe('reminder scheduler', () => {
  async function setup() {
    const { RemindersService } = await import('../src/jobs/reminders.service');
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);
    const id = await invite(w.editorAgent, w.id, r.user.id);
    const row = await t.db.one<{ response_due: Date; invited_at: Date }>(
      'SELECT response_due, invited_at FROM review_assignments WHERE public_id = $1',
      [id],
    );
    return { w, r, id, row: row!, reminders: t.app.get(RemindersService) };
  }

  const subjects = (email: string) => t.mail.to(email).map((m) => m.subject);

  it('reminds before the invitation is due, after it, then escalates — once each', async () => {
    const { w, r, row, reminders } = await setup();
    const at = (days: number) => new Date(row.invited_at.getTime() + days * DAY);

    await reminders.run(t.jbi, at(1));
    expect(subjects(r.user.email).filter((s) => s.startsWith('Reminder'))).toHaveLength(0);

    await reminders.run(t.jbi, at(5.5));
    await reminders.run(t.jbi, at(5.6));
    expect(subjects(r.user.email).filter((s) => s.startsWith('Reminder: review invitation'))).toHaveLength(1);

    await reminders.run(t.jbi, at(8));
    await reminders.run(t.jbi, at(9));
    expect(subjects(r.user.email).filter((s) => s.startsWith('Overdue: please respond'))).toHaveLength(1);

    await reminders.run(t.jbi, at(10.5));
    await reminders.run(t.jbi, at(12));
    expect(subjects(w.editor.email).filter((s) => s.includes(w.reference) && s.includes('has not responded'))).toHaveLength(1);
    expect(await auditActions(t.db, w.id)).toEqual(
      expect.arrayContaining(['review.reminder_sent', 'review.escalated']),
    );
  });

  it('reminds before a review is due, marks it overdue after, then escalates', async () => {
    const { w, r, id, reminders } = await setup();
    await r.agent.post(`/reviewer/assignments/${id}/respond`).send({ accept: true }).expect(204);
    const due = (await t.db.one<{ review_due: Date }>('SELECT review_due FROM review_assignments WHERE public_id = $1', [id]))!
      .review_due;
    const at = (days: number) => new Date(due.getTime() + days * DAY);

    await reminders.run(t.jbi, at(-10));
    expect(subjects(r.user.email).filter((s) => s.includes('due soon'))).toHaveLength(0);
    await reminders.run(t.jbi, at(-2));
    await reminders.run(t.jbi, at(-1));
    expect(subjects(r.user.email).filter((s) => s.includes('due soon'))).toHaveLength(1);

    // The sweep is journal-wide; assert on this assignment only.
    await reminders.run(t.jbi, at(1));
    expect((await r.agent.get(`/reviewer/assignments/${id}`)).body.status).toBe('overdue');
    expect(subjects(r.user.email).filter((s) => s.startsWith('Overdue: your review'))).toHaveLength(1);

    await reminders.run(t.jbi, at(8));
    await reminders.run(t.jbi, at(9));
    expect(subjects(w.editor.email).filter((s) => s.includes(w.reference) && s.includes('more than a week overdue'))).toHaveLength(1);
  });

  it('leaves closed assignments alone', async () => {
    const { w, r, id, row, reminders } = await setup();
    await w.editorAgent.post(`/editorial/assignments/${id}/cancel`).send({}).expect(204);
    const before = t.mail.to(r.user.email).length;
    await reminders.run(t.jbi, new Date(row.invited_at.getTime() + 30 * DAY));
    expect(t.mail.to(r.user.email).length).toBe(before);
  });
});
