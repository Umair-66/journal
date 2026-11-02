import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { checklistFor } from '@jbi/shared';
import { makeDocx, PDF_BYTES } from './docx';
import {
  DECLARATIONS,
  draft,
  editorialWorld,
  FULL_CHECKLIST,
  invite,
  REPORT,
  reviewed,
  reviewer,
  sendToReview,
} from './fixtures';
import {
  auditActions,
  createTestApp,
  createUser,
  draftBody,
  login,
  loginAs,
  PASSWORD,
  randomOrcid,
  sectionId,
  type TestApp,
  uniqueEmail,
} from './helpers';

// Phase 1R.3: the workflow additions from the prototype.

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

async function setReviewModel(model: 'double_blind' | 'single_anonymised') {
  await t.db.query(`UPDATE journal_settings SET value = $1 WHERE journal_id = (SELECT id FROM journals WHERE slug = 'jbi') AND key = 'review_model'`, [JSON.stringify(model)]);
}
// These tests were written with double-blind as the baseline and choose
// single-anonymised where they need it; the file leaves the journal default
// (single-anonymised, R3) for the suites after it.
afterEach(async () => {
  await setReviewModel('double_blind');
});
afterAll(async () => {
  await setReviewModel('single_anonymised');
});

async function eic() {
  const user = await createUser(t.db, { roles: ['editor_in_chief'], mfa: true });
  return { user, agent: await login(t, user) };
}

// --------------------------------------------------------------- registration

describe('registration and profile', () => {
  it('records the willing-to-review flag and expertise, and lets the user change them', async () => {
    const agent = t.agent();
    const email = uniqueEmail('willing');
    await agent
      .post('/auth/register')
      .send({
        email,
        password: PASSWORD,
        given_name: 'Willa',
        family_name: 'Reviewer',
        affiliation: 'Sindh Agriculture University',
        country: 'PK',
        orcid: randomOrcid(),
        title: 'Dr',
        expertise: 'Cotton leaf curl virus, begomoviruses',
        wants_review: true,
      })
      .expect(201);
    const me = await agent.get('/auth/me').expect(200);
    expect(me.body).toMatchObject({ title: 'Dr', expertise: 'Cotton leaf curl virus, begomoviruses', wants_review: true, wants_alerts: false });
    // Willingness grants nothing.
    expect(me.body.roles.map((r: { role: string }) => r.role)).toEqual(['author']);

    await agent.patch('/auth/me/profile').send({ wants_alerts: true, reviewing_interests: ['virology'] }).expect(204);
    const after = await agent.get('/auth/me').expect(200);
    expect(after.body).toMatchObject({ wants_alerts: true, reviewing_interests: ['virology'], wants_review: true });
    expect(await auditActions(t.db, me.body.id)).toContain('user.profile_updated');
  });

  it('refuses an empty profile update', async () => {
    const { agent } = await loginAs(t);
    await agent.patch('/auth/me/profile').send({}).expect(400);
  });
});

// --------------------------------------------------------------- submission

describe('submission: sub-topic and checklist', () => {
  it('requires a listed sub-topic when the section has sub-topics, and refuses one when it has none', async () => {
    const slug = 'public-health-surveillance';
    const section = await sectionId(t.db, slug);
    const { subtopics } = (await t.db.one<{ subtopics: string[] }>('SELECT subtopics FROM sections WHERE id = $1', [section]))!;
    expect(subtopics).toContain('Wastewater-based epidemiology');
    const { agent } = await loginAs(t);
    try {
      // Every subject area lists its sub-topics (R2): none, or one not listed, is refused.
      await agent.post('/submissions').send({ section_id: section, article_type: 'research_article' }).expect(400);
      await agent.post('/submissions').send({ section_id: section, article_type: 'research_article', subtopic: 'Pruning' }).expect(400);
      const created = await agent
        .post('/submissions')
        .send({ section_id: section, article_type: 'research_article', subtopic: 'Wastewater-based epidemiology' })
        .expect(201);
      const view = await agent.get(`/submissions/${created.body.id}`).expect(200);
      expect(view.body.subtopic).toBe('Wastewater-based epidemiology');

      // A section an admin adds without sub-topics: a sub-topic is refused, none is fine.
      await t.db.query(`UPDATE sections SET subtopics = '[]' WHERE id = $1`, [section]);
      await agent.post('/submissions').send({ section_id: section, article_type: 'research_article', subtopic: 'Ripening' }).expect(400);
      await agent.post('/submissions').send({ section_id: section, article_type: 'research_article' }).expect(201);
    } finally {
      await t.db.query('UPDATE sections SET subtopics = $2 WHERE id = $1', [section, JSON.stringify(subtopics)]);
    }
  });

  it('asks for the prototype’s nine items, plus the four anonymisation items under double-blind', async () => {
    expect(checklistFor('single_anonymised').map((i) => i.key)).toEqual([
      'scope', 'approved', 'original', 'complete', 'ethics', 'funding', 'contributions', 'permissions', 'corresponding',
    ]);
    expect(checklistFor('double_blind')).toHaveLength(13);

    const listed = await t.http().get('/public/checklist').expect(200);
    expect(listed.body).toHaveLength(13);

    const { user, agent } = await loginAs(t);
    const id = await draft(t, agent, user);
    const nine = Object.fromEntries(checklistFor('single_anonymised').map((i) => [i.key, true]));
    const refused = await agent.post(`/submissions/${id}/submit`).send({ checklist: nine }).expect(400);
    expect(refused.body.issues.map((i: { path: string }) => i.path)).toEqual([
      'checklist.anonymised', 'checklist.title_page', 'checklist.self_citation', 'checklist.metadata_removed',
    ]);

    await setReviewModel('single_anonymised');
    expect((await t.http().get('/public/checklist').expect(200)).body).toHaveLength(9);
    await agent.post(`/submissions/${id}/submit`).send({ checklist: nine }).expect(200);
    const stored = await t.db.one<{ checklist: Record<string, boolean> }>('SELECT checklist FROM submissions WHERE id = $1', [id]);
    expect(Object.keys(stored!.checklist)).toHaveLength(9);
  });

  it('accepts an optional cover letter file, which reviewers never get', async () => {
    const { user, agent } = await loginAs(t);
    const id = await draft(t, agent, user);
    await agent.post(`/submissions/${id}/files`).field('kind', 'cover_letter').attach('file', PDF_BYTES, 'cover.pdf').expect(201);
    await agent.post(`/submissions/${id}/files`).field('kind', 'cover_letter').attach('file', PDF_BYTES, 'cover2.pdf').expect(409);
  });
});

// --------------------------------------------------------------- withdrawal

describe('withdrawal', () => {
  it('lets the author withdraw under review: open invitations are cancelled and the reviewer told', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);
    const assignment = await invite(w.editorAgent, w.id, r.user.id);

    await w.authorAgent.post(`/submissions/${w.id}/withdraw`).send({ reason: 'We found an error in the data.' }).expect(204);
    const row = await t.db.one<{ stage: string; withdrawn_at: Date | null; withdrawal_reason: string }>(
      'SELECT stage, withdrawn_at, withdrawal_reason FROM submissions WHERE id = $1',
      [w.id],
    );
    expect(row).toMatchObject({ stage: 'withdrawn', withdrawal_reason: 'We found an error in the data.' });
    expect(row!.withdrawn_at).not.toBeNull();
    const a = await t.db.one<{ status: string }>('SELECT status FROM review_assignments WHERE public_id = $1', [assignment]);
    expect(a!.status).toBe('cancelled');
    expect(t.mail.to(r.user.email).at(-1)!.text).toMatch(/no longer need your review/);
    expect(await auditActions(t.db, w.id)).toContain('submission.withdrawn');
    // The author's view says when, not why to anyone else.
    const view = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
    expect(view.body.withdrawn_at).not.toBeNull();
  });

  it('can withdraw while a revision is requested', async () => {
    const w = await reviewed(t);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'major_revision', letter_to_author: 'Please revise the statistics section thoroughly.' })
      .expect(204);
    await w.authorAgent.post(`/submissions/${w.id}/withdraw`).send({ reason: 'Submitting elsewhere instead.' }).expect(204);
  });

  it('cannot withdraw after a final decision (gate throws, 422)', async () => {
    const w = await reviewed(t);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'reject', letter_to_author: 'We are unable to accept this manuscript, sorry.' })
      .expect(204);
    const res = await w.authorAgent.post(`/submissions/${w.id}/withdraw`).send({ reason: 'Too late to withdraw now.' }).expect(422);
    expect(res.body).toMatchObject({ code: 'gate', gate: 'withdraw' });

    const d = await editorialWorld(t);
    await d.editorAgent
      .post(`/editorial/submissions/${d.id}/desk-reject`)
      .send({ letter_to_author: 'Outside the scope of the journal, regrettably.' })
      .expect(204);
    await d.authorAgent.post(`/submissions/${d.id}/withdraw`).send({ reason: 'Too late to withdraw now.' }).expect(422);
  });

  it('cannot withdraw a draft, or someone else’s submission (403), or a frozen one (409)', async () => {
    const { user, agent } = await loginAs(t);
    const id = await draft(t, agent, user);
    await agent.post(`/submissions/${id}/withdraw`).send({ reason: 'Never submitted it.' }).expect(422);

    const w = await editorialWorld(t);
    const { agent: stranger } = await loginAs(t);
    await stranger.post(`/submissions/${w.id}/withdraw`).send({ reason: 'Not my paper at all.' }).expect(403);
    await t.db.query(`UPDATE submissions SET frozen_at = now() WHERE id = $1`, [w.id]);
    await w.authorAgent.post(`/submissions/${w.id}/withdraw`).send({ reason: 'Frozen paper here.' }).expect(409);
  });
});

// ----------------------------------------------------------- handling editor

describe('handling editor', () => {
  it('assigns an editor as an explicit step: submitted → with_editor → screening → under_review', async () => {
    const w = await editorialWorld(t);
    const chief = await eic();
    await w.editorAgent.put(`/editorial/submissions/${w.id}/handling-editor`).send({ editor_id: chief.user.id }).expect(204);
    let row = await t.db.one<{ stage: string; handling_editor_id: string }>('SELECT stage, handling_editor_id FROM submissions WHERE id = $1', [w.id]);
    expect(row).toMatchObject({ stage: 'with_editor', handling_editor_id: chief.user.id });
    expect(t.mail.to(chief.user.email).at(-1)!.text).toContain('handling editor');
    expect(await auditActions(t.db, w.id)).toContain('submission.handling_editor_assigned');

    await w.editorAgent.put(`/editorial/submissions/${w.id}/similarity`).send({ total: 6, max_source: 1 }).expect(204);
    row = await t.db.one('SELECT stage, handling_editor_id FROM submissions WHERE id = $1', [w.id]);
    expect(row!.stage).toBe('screening');
    await w.editorAgent.post(`/editorial/submissions/${w.id}/send-to-review`).expect(204);
    const view = await w.editorAgent.get(`/editorial/submissions/${w.id}`).expect(200);
    expect(view.body.handling_editor).toMatchObject({ id: chief.user.id });
  });

  it('desk-rejects from with_editor, as a distinct decision kind', async () => {
    const w = await editorialWorld(t);
    await w.editorAgent.put(`/editorial/submissions/${w.id}/handling-editor`).send({ editor_id: w.editor.id }).expect(204);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/desk-reject`)
      .send({ letter_to_author: 'Outside the scope of the journal, regrettably.' })
      .expect(204);
    const d = await t.db.one<{ decision: string }>('SELECT decision FROM editorial_decisions WHERE submission_id = $1', [w.id]);
    expect(d!.decision).toBe('desk_reject');
  });

  it('makes whoever sends to review the handling editor when none was named', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const row = await t.db.one<{ handling_editor_id: string }>('SELECT handling_editor_id FROM submissions WHERE id = $1', [w.id]);
    expect(row!.handling_editor_id).toBe(w.editor.id);
  });

  it('refuses an editor of another section, an author of the paper, and non-editors (422, 422, 403)', async () => {
    const w = await editorialWorld(t);
    const elsewhere = await createUser(t.db, { roles: [{ role: 'section_editor', section_id: await sectionId(t.db, 'biomedical-science-diagnostics') }], mfa: true });
    await w.editorAgent.put(`/editorial/submissions/${w.id}/handling-editor`).send({ editor_id: elsewhere.id }).expect(422);

    const authorEditor = await createUser(t.db, { roles: ['editor_in_chief'], mfa: true });
    await t.db.query(
      `INSERT INTO contributors (journal_id, submission_id, user_id, given_name, family_name, email, affiliation, orcid, sort_order)
       VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, $2, 'X', 'Y', $3, 'Z', $4, 9)`,
      [w.id, authorEditor.id, authorEditor.email, authorEditor.orcid],
    );
    await w.editorAgent.put(`/editorial/submissions/${w.id}/handling-editor`).send({ editor_id: authorEditor.id }).expect(422);

    await w.authorAgent.put(`/editorial/submissions/${w.id}/handling-editor`).send({ editor_id: w.editor.id }).expect(403);
    const r = await reviewer(t);
    await r.agent.put(`/editorial/submissions/${w.id}/handling-editor`).send({ editor_id: w.editor.id }).expect(403);
  });

  it('cannot be assigned after a decision (gate throws, 422)', async () => {
    const w = await reviewed(t);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'reject', letter_to_author: 'We are unable to accept this manuscript, sorry.' })
      .expect(204);
    const res = await w.editorAgent.put(`/editorial/submissions/${w.id}/handling-editor`).send({ editor_id: w.editor.id }).expect(422);
    expect(res.body.gate).toBe('handling_editor');
  });
});

// ------------------------------------------------------------ people search

describe('people search', () => {
  it('finds reviewers, editors and willing reviewers by role, name or expertise, with their load', async () => {
    const w = await editorialWorld(t);
    const tag = `xylem${Date.now()}`;
    const busy = await reviewer(t, { reviewing_interests: [tag] });
    const willing = await createUser(t.db, { roles: ['author'] });
    await t.db.query(`UPDATE users SET wants_review = true, expertise = $2 WHERE id = $1`, [willing.id, `${tag} hydraulics`]);
    const authorOnly = await createUser(t.db, { roles: ['author'] });
    await t.db.query(`UPDATE users SET expertise = $2 WHERE id = $1`, [authorOnly.id, `${tag} too`]);

    await sendToReview(w.editorAgent, w.id);
    await invite(w.editorAgent, w.id, busy.user.id);

    const res = await w.editorAgent.get('/editorial/people').query({ role: 'reviewer', q: tag }).expect(200);
    const ids = res.body.map((p: { id: string }) => p.id);
    expect(ids).toEqual(expect.arrayContaining([busy.user.id, willing.id]));
    expect(ids).not.toContain(authorOnly.id);
    expect(res.body.find((p: { id: string }) => p.id === busy.user.id).active_load).toBe(1);
    expect(res.body.find((p: { id: string }) => p.id === willing.id)).toMatchObject({ wants_review: true, roles: ['author'] });

    const editors = await w.editorAgent.get('/editorial/people').query({ role: 'section_editor', q: w.editor.family_name }).expect(200);
    expect(editors.body.map((p: { id: string }) => p.id)).toContain(w.editor.id);
  });

  it('does not search authors, and is closed to non-editors (422, 403)', async () => {
    const w = await editorialWorld(t);
    await w.editorAgent.get('/editorial/people').query({ role: 'author' }).expect(422);
    await w.authorAgent.get('/editorial/people').expect(403);
  });

  it('puts willing reviewers in the per-submission reviewer search, and inviting one makes them a reviewer', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const willing = await createUser(t.db, { roles: ['author'] });
    await t.db.query(`UPDATE users SET wants_review = true, expertise = 'stomatal conductance under drought' WHERE id = $1`, [willing.id]);
    const found = await w.editorAgent.get(`/editorial/submissions/${w.id}/reviewers`).query({ q: 'stomatal' }).expect(200);
    expect(found.body.find((r: { id: string }) => r.id === willing.id)).toMatchObject({ has_reviewer_role: false });

    await invite(w.editorAgent, w.id, willing.id);
    const role = await t.db.one(`SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'reviewer'`, [willing.id]);
    expect(role).toBeDefined();
    expect(await auditActions(t.db, willing.id)).toContain('role.granted');
  });
});

// ------------------------------------------------------------ invite by email

describe('invite a reviewer by email', () => {
  it('creates an account with the reviewer role only, sends a set-password link and the invitation', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const email = uniqueEmail('new.reviewer');
    const res = await w.editorAgent
      .post(`/editorial/submissions/${w.id}/assignments/by-email`)
      .send({ email, given_name: 'Nadia', family_name: 'Newcomer', affiliation: 'Lahore Plant Institute', country: 'PK', orcid: randomOrcid() })
      .expect(201);
    expect(res.body.account_created).toBe(true);
    const user = await t.db.one<{ id: string; password_hash: string | null }>('SELECT id, password_hash FROM users WHERE email = $1', [email]);
    expect(user!.password_hash).toBeNull();
    const roles = await t.db.query<{ role: string }>('SELECT role FROM user_roles WHERE user_id = $1', [user!.id]);
    expect(roles.rows.map((r) => r.role)).toEqual(['reviewer']);
    const subjects = t.mail.to(email).map((m) => m.subject).join(' | ');
    expect(subjects).toMatch(/account/i);
    expect(t.mail.to(email).some((m) => m.text.includes(`/reviews/${res.body.id}`))).toBe(true);
    expect(await auditActions(t.db, user!.id)).toEqual(expect.arrayContaining(['user.created_by_invitation', 'role.granted']));
  });

  it('uses an existing account, adding the reviewer role', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const existing = await createUser(t.db, { roles: ['author'] });
    const res = await w.editorAgent
      .post(`/editorial/submissions/${w.id}/assignments/by-email`)
      .send({ email: existing.email, given_name: 'Ignored', family_name: 'Ignored', affiliation: 'Ignored', country: 'PK', orcid: randomOrcid() })
      .expect(201);
    expect(res.body.account_created).toBe(false);
    expect(await t.db.one(`SELECT 1 FROM user_roles WHERE user_id = $1 AND role = 'reviewer'`, [existing.id])).toBeDefined();
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/assignments/by-email`)
      .send({ email: existing.email, given_name: 'A', family_name: 'B', affiliation: 'C', country: 'PK', orcid: randomOrcid() })
      .expect(409);
  });

  it('refuses a conflicted reviewer and leaves no account behind (422)', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const email = uniqueEmail('colleague');
    const res = await w.editorAgent
      .post(`/editorial/submissions/${w.id}/assignments/by-email`)
      .send({ email, given_name: 'Colleague', family_name: 'Same', affiliation: w.author.affiliation, country: 'PK', orcid: randomOrcid() })
      .expect(422);
    expect(res.body.gate).toBe('conflict_of_interest');
    expect(await t.db.one('SELECT 1 FROM users WHERE email = $1', [email])).toBeUndefined();
  });

  it('is for editors only (403)', async () => {
    const w = await editorialWorld(t);
    await w.authorAgent
      .post(`/editorial/submissions/${w.id}/assignments/by-email`)
      .send({ email: uniqueEmail(), given_name: 'A', family_name: 'B', affiliation: 'C', country: 'PK', orcid: randomOrcid() })
      .expect(403);
  });
});

// ------------------------------------------------------------------ notes

describe('internal notes', () => {
  it('appear in the editor view and the audit export, are audited without their text, and are closed to others', async () => {
    const w = await editorialWorld(t);
    const res = await w.editorAgent.post(`/editorial/submissions/${w.id}/notes`).send({ body: 'NOTE-TEXT: author is a known resubmitter' }).expect(201);
    const view = await w.editorAgent.get(`/editorial/submissions/${w.id}`).expect(200);
    expect(view.body.notes).toEqual([expect.objectContaining({ id: res.body.id, body: 'NOTE-TEXT: author is a known resubmitter' })]);
    const event = await t.db.one<{ payload: Record<string, unknown> }>(
      `SELECT payload FROM audit_events WHERE subject_id = $1 AND action = 'note.added'`,
      [w.id],
    );
    expect(JSON.stringify(event!.payload)).not.toContain('NOTE-TEXT');

    await w.authorAgent.post(`/editorial/submissions/${w.id}/notes`).send({ body: 'Not allowed' }).expect(403);
    const r = await reviewer(t);
    await r.agent.post(`/editorial/submissions/${w.id}/notes`).send({ body: 'Not allowed' }).expect(403);
  });
});

// ------------------------------------------------------- review attachments

describe('review attachments', () => {
  async function inProgress() {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const rs = [];
    for (let i = 0; i < 2; i++) {
      const r = await reviewer(t);
      const assignment = await invite(w.editorAgent, w.id, r.user.id);
      await r.agent.post(`/reviewer/assignments/${assignment}/respond`).send({ accept: true }).expect(204);
      rs.push({ ...r, assignment });
    }
    return { ...w, reviewers: rs };
  }

  it('takes one file per review, scrubbed of the reviewer’s name, removable until the report is in', async () => {
    const w = await inProgress();
    const r = w.reviewers[0]!;
    const docx = await makeDocx({ author: `${r.user.given_name} ${r.user.family_name}` });
    await r.agent.post(`/reviewer/assignments/${r.assignment}/attachment`).attach('file', docx, 'my-notes.docx').expect(204);
    await r.agent.post(`/reviewer/assignments/${r.assignment}/attachment`).attach('file', docx, 'again.docx').expect(409);
    const own = await r.agent.get(`/reviewer/assignments/${r.assignment}`).expect(200);
    expect(own.body.attachment).toMatchObject({ name: 'review-attachment-round-1.docx' });
    // The other reviewer sees nothing of it.
    const other = await w.reviewers[1]!.agent.get(`/reviewer/assignments/${w.reviewers[1]!.assignment}`).expect(200);
    expect(other.body.attachment).toBeNull();
    expect(JSON.stringify(other.body)).not.toContain('attachment-round');

    await r.agent.delete(`/reviewer/assignments/${r.assignment}/attachment`).expect(204);
    await r.agent.post(`/reviewer/assignments/${r.assignment}/attachment`).attach('file', docx, 'notes.docx').expect(204);
    await r.agent.post(`/reviewer/assignments/${r.assignment}/report`).send(REPORT).expect(204);
    await r.agent.delete(`/reviewer/assignments/${r.assignment}/attachment`).expect(409);

    const stored = await t.db.one<{ storage_key: string; metadata_scrubbed_at: Date | null }>(
      `SELECT f.storage_key, f.metadata_scrubbed_at FROM submission_files f
         JOIN review_assignments a ON a.attachment_file_id = f.id WHERE a.public_id = $1`,
      [r.assignment],
    );
    expect(stored!.metadata_scrubbed_at).not.toBeNull();
    const { allDocxText } = await import('./docx');
    expect(await allDocxText(await t.storage.get(process.env.S3_BUCKET_PRIVATE!, stored!.storage_key))).not.toContain(r.user.family_name);
    expect(await auditActions(t.db, w.id)).toEqual(expect.arrayContaining(['review.attachment_uploaded', 'review.attachment_removed']));
  });

  it('is refused to a reviewer it is not assigned to (403)', async () => {
    const w = await inProgress();
    const stranger = await reviewer(t);
    await stranger.agent.post(`/reviewer/assignments/${w.reviewers[0]!.assignment}/attachment`).attach('file', PDF_BYTES, 'x.pdf').expect(403);
  });

  it('reaches the author only once forwarded, cleared and the round decided — under a neutral name', async () => {
    const w = await inProgress();
    const [r1, r2] = w.reviewers as [(typeof w.reviewers)[number], (typeof w.reviewers)[number]];
    await r1.agent.post(`/reviewer/assignments/${r1.assignment}/attachment`).attach('file', PDF_BYTES, `${r1.user.family_name}-markup.pdf`).expect(204);
    for (const r of [r1, r2]) await r.agent.post(`/reviewer/assignments/${r.assignment}/report`).send(REPORT).expect(204);

    const file = await t.db.one<{ public_id: string }>(
      `SELECT f.public_id FROM submission_files f JOIN review_assignments a ON a.attachment_file_id = f.id WHERE a.public_id = $1`,
      [r1.assignment],
    );
    // Not in the author's view, and not downloadable, before anything else.
    let view = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
    expect(JSON.stringify(view.body)).not.toContain(file!.public_id);
    await w.authorAgent.get(`/submissions/${w.id}/files/${file!.public_id}/url`).expect(403);

    // A PDF cannot be scrubbed: forwarding waits for an editor to clear it.
    await w.editorAgent.post(`/editorial/assignments/${r1.assignment}/attachment/forward`).expect(422);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/files/${file!.public_id}/clear`)
      .send({ note: 'Checked PDF properties and annotations: no name.' })
      .expect(204);
    await w.editorAgent.post(`/editorial/assignments/${r1.assignment}/attachment/forward`).expect(204);
    await w.editorAgent.post(`/editorial/assignments/${r1.assignment}/attachment/forward`).expect(409);
    // Forwarded, but the round has no decision yet.
    view = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
    expect(JSON.stringify(view.body)).not.toContain(file!.public_id);

    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'minor_revision', letter_to_author: 'Please address both reviewers’ comments.' })
      .expect(204);
    view = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
    expect(view.body.reviews[0].attachment).toEqual({ id: file!.public_id, name: 'reviewer-1-round-1-attachment.pdf' });
    expect(view.body.reviews[1].attachment).toBeUndefined();
    expect(view.body.files.some((f: { kind: string }) => f.kind === 'review_attachment')).toBe(false);
    const signed = vi.spyOn(t.storage, 'signedGetUrl');
    await w.authorAgent.get(`/submissions/${w.id}/files/${file!.public_id}/url`).expect(200);
    // The memory double ignores the download name; the S3 one sets Content-Disposition from it.
    expect((signed.mock.calls.at(-1) as unknown[] | undefined)?.[2]).toBe('reviewer-1-round-1-attachment.pdf');
    signed.mockRestore();
    expect(JSON.stringify(view.body)).not.toContain(r1.user.family_name);
    // An author cannot delete a reviewer's file.
    await w.authorAgent.delete(`/submissions/${w.id}/files/${file!.public_id}`).expect(403);
    expect(await auditActions(t.db, w.id)).toContain('review.attachment_forwarded');
  });

  it('cannot be forwarded by someone outside the section (403)', async () => {
    const w = await inProgress();
    const outsider = await createUser(t.db, { roles: [{ role: 'section_editor', section_id: await sectionId(t.db, 'biomedical-science-diagnostics') }], mfa: true });
    await (await login(t, outsider)).post(`/editorial/assignments/${w.reviewers[0]!.assignment}/attachment/forward`).expect(403);
  });
});

// ---------------------------------------------------------------- revision

describe('revision with tracked, clean and response files', () => {
  async function revisionRequested() {
    const w = await reviewed(t);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'major_revision', letter_to_author: 'Please revise the statistics section thoroughly.' })
      .expect(204);
    return w;
  }

  it('takes the three as distinct kinds, and reviewers get the clean and tracked versions under neutral names', async () => {
    const w = await revisionRequested();
    const upload = (kind: string, file: Buffer, name: string) =>
      w.authorAgent.post(`/submissions/${w.id}/files`).field('kind', kind).attach('file', file, name);
    await upload('revised_clean', await makeDocx(), 'clean.docx').expect(201);
    await upload('revision', await makeDocx(), 'also-clean.docx').expect(409);
    await upload('revised_tracked', await makeDocx(), 'tracked.docx').expect(201);
    await w.authorAgent.post(`/submissions/${w.id}/resubmit`).expect(422);
    await upload('response_to_reviewers', await makeDocx(), 'response.docx').expect(201);
    await w.authorAgent.post(`/submissions/${w.id}/resubmit`).expect(200);

    const r = w.reviewers[0]!;
    const next = await t.db.one<{ public_id: string }>(
      `SELECT a.public_id FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
        WHERE a.reviewer_id = $1 AND a.submission_id = $2 AND r.round_number = 2`,
      [r.user.id, w.id],
    );
    await r.agent.post(`/reviewer/assignments/${next!.public_id}/respond`).send({ accept: true }).expect(204);
    const view = await r.agent.get(`/reviewer/assignments/${next!.public_id}`).expect(200);
    expect(view.body.files.map((f: { name: string }) => f.name)).toEqual(
      expect.arrayContaining(['revised-clean-round-2.docx', 'revised-tracked-round-2.docx', 'response-to-reviewers-round-2.docx']),
    );
  });
});

// ---------------------------------------------------------------- timeline

describe('author timeline', () => {
  it('lists public events in order, with no actor and no payload', async () => {
    const w = await reviewed(t);
    await w.editorAgent.post(`/editorial/submissions/${w.id}/notes`).send({ body: 'NOTE-IN-TIMELINE?' }).expect(201);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'minor_revision', letter_to_author: 'Please address both reviewers’ comments.' })
      .expect(204);
    const view = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
    expect(view.body.timeline.map((e: { event: string }) => e.event)).toEqual([
      'Draft started',
      'Submitted',
      'Sent for peer review',
      'Decision: minor revision',
    ]);
    for (const e of view.body.timeline) expect(Object.keys(e).sort()).toEqual(['at', 'event']);
    expect(JSON.stringify(view.body)).not.toContain('NOTE-IN-TIMELINE');
  });
});

// ------------------------------------------------------------ review model

describe('review model', () => {
  it('double-blind: a manuscript with comments is held until an editor clears it', async () => {
    const { user, agent } = await loginAs(t);
    const created = await agent.post('/submissions').send(await draftBody(t.db, await sectionId(t.db), 'research_article')).expect(201);
    const res = await agent
      .post(`/submissions/${created.body.id}/files`)
      .field('kind', 'manuscript_anonymised')
      .attach('file', await makeDocx({ author: user.family_name, comments: true }), 'm.docx')
      .expect(201);
    expect(res.body.scrubbed).toBe(false);
  });

  it('single-anonymised: released on ingest with the reason recorded, properties still stripped; the reviewer payload still names no author', async () => {
    await setReviewModel('single_anonymised');
    const w = await editorialWorld(t);
    const author = w.author;
    // A manuscript with tracked changes by the author: held under double-blind.
    const created = await w.authorAgent.post('/submissions').send(await draftBody(t.db, w.section, 'research_article')).expect(201);
    const id: string = created.body.id;
    await w.authorAgent
      .put(`/submissions/${id}/metadata`)
      .send({
        title: 'Root architecture under salinity',
        abstract: 'We phenotyped roots of 200 rice lines under salt stress.',
        keywords: ['rice', 'roots', 'salinity'],
        contributors: [
          { given_name: author.given_name, family_name: author.family_name, email: author.email, affiliation: author.affiliation, country: 'PK', orcid: author.orcid, is_corresponding: true },
        ],
      })
      .expect(204);
    const manuscript = await w.authorAgent
      .post(`/submissions/${id}/files`)
      .field('kind', 'manuscript_anonymised')
      .attach('file', await makeDocx({ author: author.family_name, trackedChanges: true }), 'm.docx')
      .expect(201);
    expect(manuscript.body.scrubbed).toBe(true);
    const title = await w.authorAgent.post(`/submissions/${id}/files`).field('kind', 'title_page').attach('file', PDF_BYTES, 't.pdf').expect(201);
    expect(title.body.scrubbed).toBe(false);
    await w.authorAgent.put(`/submissions/${id}/declarations`).send(DECLARATIONS).expect(204);
    await w.authorAgent.post(`/submissions/${id}/submit`).send({ checklist: FULL_CHECKLIST }).expect(200);

    const report = await t.db.one<{ scrub_report: Record<string, unknown> }>('SELECT scrub_report FROM submission_files WHERE public_id = $1', [manuscript.body.id]);
    expect(report!.scrub_report).toMatchObject({ released_under: 'single_anonymised' });
    expect(report!.scrub_report.removed_parts).toEqual(expect.arrayContaining(['docProps/core.xml']));

    // No editor clearance needed to send it to review.
    await sendToReview(w.editorAgent, id);
    const r = await reviewer(t);
    const assignment = await invite(w.editorAgent, id, r.user.id);
    await r.agent.post(`/reviewer/assignments/${assignment}/respond`).send({ accept: true }).expect(204);
    const view = await r.agent.get(`/reviewer/assignments/${assignment}`).expect(200);
    expect(view.body.files.map((f: { kind: string }) => f.kind)).toEqual(['manuscript_anonymised']);
    const text = JSON.stringify(view.body).toLowerCase();
    for (const needle of [author.family_name, author.email, author.orcid, author.affiliation, 'contributors', 'given_name']) {
      expect(text).not.toContain(needle.toLowerCase());
    }
  });

  it('an unreadable review_model value counts as double-blind', async () => {
    await t.db.query(`UPDATE journal_settings SET value = '"anything"' WHERE key = 'review_model'`);
    expect((await t.http().get('/public/checklist').expect(200)).body).toHaveLength(13);
  });
});

