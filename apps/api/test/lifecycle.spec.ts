import { authenticator } from 'otplib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeDocx } from './docx';
import {
  editorialWorld,
  invite,
  pdfText,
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

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

const LETTER = 'Dear author, thank you for your submission. Please see the comments below.';

describe('review form', () => {
  it('stores the five scores, both comment fields, the recommendation and a COI declaration', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);
    const id = await invite(w.editorAgent, w.id, r.user.id);
    await r.agent.post(`/reviewer/assignments/${id}/report`).send(REPORT).expect(409); // not accepted yet
    await r.agent.post(`/reviewer/assignments/${id}/respond`).send({ accept: true }).expect(204);

    await r.agent.post(`/reviewer/assignments/${id}/report`).send({ ...REPORT, clarity: 0 }).expect(400);
    await r.agent.post(`/reviewer/assignments/${id}/report`).send({ ...REPORT, author_comments: '' }).expect(400);
    await r.agent
      .post(`/reviewer/assignments/${id}/report`)
      .send({ ...REPORT, conflict_declared: true, conflict_detail: 'Former student of the PI' })
      .expect(204);
    await r.agent.post(`/reviewer/assignments/${id}/report`).send(REPORT).expect(409);

    const row = await t.db.one<Record<string, unknown>>(
      `SELECT rep.* FROM review_reports rep JOIN review_assignments a ON a.id = rep.assignment_id WHERE a.public_id = $1`,
      [id],
    );
    expect(row).toMatchObject({
      originality: 4,
      design_soundness: 3,
      statistics: 3,
      conclusions: 4,
      clarity: 4,
      recommendation: 'minor_revision',
      author_comments: REPORT.author_comments,
      editor_comments: REPORT.editor_comments,
      conflict_declared: true,
      conflict_detail: 'Former student of the PI',
    });
    const view = await w.editorAgent.get(`/editorial/submissions/${w.id}`).expect(200);
    expect(view.body.assignments[0].status).toBe('submitted');
    expect(t.mail.to(w.editor.email).at(-1)!.subject).toContain('Review report submitted');
    expect(await auditActions(t.db, w.id)).toContain('review.submitted');
  });

  it('answers 403 when a reviewer submits a report on someone else’s assignment', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);
    const id = await invite(w.editorAgent, w.id, r.user.id);
    await r.agent.post(`/reviewer/assignments/${id}/respond`).send({ accept: true }).expect(204);
    const other = await reviewer(t);
    await other.agent.post(`/reviewer/assignments/${id}/report`).send(REPORT).expect(403);
  });
});

describe('decisions', () => {
  it('refuses a decision with fewer than two reports in the round (422)', async () => {
    const w = await editorialWorld(t);
    await sendToReview(w.editorAgent, w.id);
    const r = await reviewer(t);
    const id = await invite(w.editorAgent, w.id, r.user.id);
    await r.agent.post(`/reviewer/assignments/${id}/respond`).send({ accept: true }).expect(204);
    await r.agent.post(`/reviewer/assignments/${id}/report`).send(REPORT).expect(204);
    const res = await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'minor_revision', letter_to_author: LETTER })
      .expect(422);
    expect(res.body.reasons[0]).toContain('At least two review reports');
  });

  it('offers a decision letter carrying the reviewers’ author comments, numbered', async () => {
    const w = await reviewed(t, { reports: [{ author_comments: 'First reviewer says: add a control.' }, {}] });
    const view = await w.editorAgent.get(`/editorial/submissions/${w.id}`).expect(200);
    const letter: string = view.body.templates.decisions.major_revision;
    expect(letter).toContain('Reviewer 1:\nFirst reviewer says: add a control.');
    expect(letter).toContain('Reviewer 2:');
    expect(letter).not.toContain(w.reviewers[0]!.user.family_name);
    expect(letter).not.toContain(REPORT.editor_comments);
  });

  it('records a revision decision, closes the round, writes to the author and withdraws open invitations', async () => {
    const w = await reviewed(t);
    const straggler = await reviewer(t);
    const pending = await invite(w.editorAgent, w.id, straggler.user.id);

    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'major_revision', letter_to_author: LETTER, internal_note: 'Reviewers agree.' })
      .expect(204);

    const author = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
    expect(author.body.stage).toBe('revision_requested');
    expect(author.body.decisions.at(-1)).toMatchObject({ decision: 'major_revision', letter_to_author: LETTER });
    expect(t.mail.to(w.author.email).at(-1)!.subject).toBe(`Decision on ${w.reference}`);
    expect((await straggler.agent.get(`/reviewer/assignments/${pending}`)).body.status).toBe('cancelled');
    expect(await auditActions(t.db, w.id)).toContain('decision.major_revision');

    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'accept', letter_to_author: LETTER })
      .expect(422);
  });

  it('refuses to accept without a similarity check made in the current round', async () => {
    const w = await reviewed(t);
    // The only similarity check predates this round.
    await t.db.query(
      `UPDATE submissions SET similarity_checked_at = (SELECT opened_at - interval '1 minute' FROM submission_rounds
        WHERE submission_id = $1 AND round_number = 1) WHERE id = $1`,
      [w.id],
    );
    const res = await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'accept', letter_to_author: LETTER })
      .expect(422);
    expect(res.body.reasons.join(' ')).toContain('similarity check');
    await w.editorAgent.put(`/editorial/submissions/${w.id}/similarity`).send({ total: 6, max_source: 1 }).expect(204);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'accept', letter_to_author: LETTER })
      .expect(204);
    expect((await w.authorAgent.get(`/submissions/${w.id}`)).body.stage).toBe('accepted');
  });

  it('rejects after review, closing the submission', async () => {
    const w = await reviewed(t);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'reject', letter_to_author: LETTER })
      .expect(204);
    const row = await t.db.one<{ stage: string; closed_at: Date | null }>(
      'SELECT stage, closed_at FROM submissions WHERE id = $1',
      [w.id],
    );
    expect(row).toMatchObject({ stage: 'rejected' });
    expect(row!.closed_at).not.toBeNull();
  });

  it('answers 403 when a section editor of another section tries to decide', async () => {
    const w = await reviewed(t);
    const outsider = await loginAs(t, {
      roles: [{ role: 'section_editor', section_id: await sectionId(t.db, 'biomedical-science-diagnostics') }],
    });
    await outsider.agent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'accept', letter_to_author: LETTER })
      .expect(403);
  });
});

describe('revision round', () => {
  async function revisionRequested() {
    const w = await reviewed(t);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'minor_revision', letter_to_author: LETTER })
      .expect(204);
    return w;
  }

  it('needs a revised manuscript and a response to reviewers before resubmitting', async () => {
    const w = await revisionRequested();
    const res = await w.authorAgent.post(`/submissions/${w.id}/resubmit`).expect(422);
    expect(res.body.missing).toEqual(['revised manuscript', 'response to reviewers']);
  });

  it('opens round 2, attaches the files and re-invites the same reviewers by default', async () => {
    const w = await revisionRequested();
    for (const kind of ['revision', 'response_to_reviewers']) {
      await w.authorAgent
        .post(`/submissions/${w.id}/files`)
        .field('kind', kind)
        .attach('file', await makeDocx({ author: 'Author Name Again' }), `${kind}.docx`)
        .expect(201);
    }
    const res = await w.authorAgent.post(`/submissions/${w.id}/resubmit`).expect(200);
    expect(res.body).toEqual({ round: 2, reinvited: 2 });

    const view = await w.editorAgent.get(`/editorial/submissions/${w.id}`).expect(200);
    expect(view.body.stage).toBe('under_review');
    expect(view.body.current_round).toBe(2);
    const round2 = view.body.assignments.filter((a: { round_number: number }) => a.round_number === 2);
    expect(round2.map((a: { reviewer_id: string }) => a.reviewer_id).sort()).toEqual(
      w.reviewers.map((r) => r.user.id).sort(),
    );
    expect(round2.every((a: { status: string }) => a.status === 'invited')).toBe(true);
    expect(
      view.body.files.filter((f: { round_number: number }) => f.round_number === 2).map((f: { kind: string }) => f.kind).sort(),
    ).toEqual(['response_to_reviewers', 'revision']);

    // Each reviewer gets a fresh invitation and, once accepted, sees round 2's files.
    const r = w.reviewers[0]!;
    const assignment = round2.find((a: { reviewer_id: string }) => a.reviewer_id === r.user.id).id;
    expect(t.mail.to(r.user.email).at(-1)!.text).toContain(`/reviews/${assignment}`);
    await r.agent.post(`/reviewer/assignments/${assignment}/respond`).send({ accept: true }).expect(204);
    const reviewerView = await r.agent.get(`/reviewer/assignments/${assignment}`).expect(200);
    expect(reviewerView.body.files.map((f: { name: string }) => f.name)).toEqual([
      'manuscript-round-1.docx',
      'revision-round-2.docx',
      'response-to-reviewers-round-2.docx',
    ]);
    expect(await auditActions(t.db, w.id)).toContain('submission.resubmitted');
  });

  it('answers 403 when someone other than the author resubmits', async () => {
    const w = await revisionRequested();
    const { agent } = await loginAs(t);
    await agent.post(`/submissions/${w.id}/resubmit`).expect(403);
  });

  it('refuses a resubmission nobody asked for (409)', async () => {
    const w = await editorialWorld(t);
    await w.authorAgent.post(`/submissions/${w.id}/resubmit`).expect(409);
  });
});

describe('audit export', () => {
  it('produces one PDF with every report (both comment fields) and every decision', async () => {
    const w = await reviewed(t, { reports: [{ author_comments: 'Public remark from reviewer one, please add a control.' }, {}] });
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'minor_revision', letter_to_author: LETTER })
      .expect(204);
    const eic = await loginAs(t, { roles: ['editor_in_chief'] });
    const res = await eic.agent
      .get(`/editorial/submissions/${w.id}/audit-export.pdf`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    const pdf = res.body as Buffer;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');

    const text = pdfText(pdf);
    expect(text).toContain(w.reference);
    expect(text).toContain('Public remark from reviewer one');
    expect(text).toContain(REPORT.editor_comments.slice(0, 30));
    expect(text).toContain(w.reviewers[0]!.user.family_name);
    expect(text).toContain('Decision: minor revision');
    expect(text).toContain('review.submitted');
    expect(await auditActions(t.db, w.id)).toContain('audit.exported');
  });

  it('is restricted to the EiC and Journal Manager (403 for a section editor)', async () => {
    const w = await reviewed(t);
    await w.editorAgent.get(`/editorial/submissions/${w.id}/audit-export.pdf`).expect(403);
  });
});

describe('audit log', () => {
  it('is append-only: the database refuses UPDATE and DELETE', async () => {
    const w = await editorialWorld(t);
    await expect(t.db.query(`UPDATE audit_events SET action = 'x' WHERE subject_id = $1`, [w.id])).rejects.toThrow(
      /append-only/,
    );
    await expect(t.db.query('DELETE FROM audit_events WHERE subject_id = $1', [w.id])).rejects.toThrow(/append-only/);
  });
});

// The demo path from DELIVERY_PLAN 1d exit gate: register → submit → screen →
// assign two reviewers → both review → decide → revise → accept, through the
// api, with every step in the audit log.
describe('end-to-end lifecycle', () => {
  it('runs a manuscript from registration to acceptance with a complete audit trail', async () => {
    const section = await sectionId(t.db, 'molecular-biology-genetics');
    const editorUser = await createUser(t.db, { roles: [{ role: 'section_editor', section_id: section }], mfa: false });

    // Register and verify.
    const author = t.agent();
    const email = uniqueEmail('e2e-author');
    const orcid = randomOrcid();
    await author
      .post('/auth/register')
      .send({ email, password: PASSWORD, given_name: 'Sana', family_name: 'Mirza', affiliation: 'UAF', country: 'PK', orcid })
      .expect(201);
    const token = new URL(t.mail.lastLink(email)).searchParams.get('token');
    await author.post('/auth/verify-email').send({ token }).expect(204);

    // Submit.
    const draft = await author.post('/submissions').send(await draftBody(t.db, section, 'research_article')).expect(201);
    const id: string = draft.body.id;
    await author
      .put(`/submissions/${id}/metadata`)
      .send({
        title: 'A GWAS of heat tolerance in rice',
        abstract: 'We report loci for heat tolerance.',
        keywords: ['rice', 'heat', 'GWAS'],
        contributors: [
          { given_name: 'Sana', family_name: 'Mirza', email, affiliation: 'UAF', country: 'PK', orcid, is_corresponding: true },
        ],
      })
      .expect(204);
    await author.post(`/submissions/${id}/files`).field('kind', 'manuscript_anonymised').attach('file', await makeDocx(), 'm.docx').expect(201);
    await author.post(`/submissions/${id}/files`).field('kind', 'title_page').attach('file', await makeDocx(), 't.docx').expect(201);
    const { DECLARATIONS, FULL_CHECKLIST } = await import('./fixtures');
    await author.put(`/submissions/${id}/declarations`).send(DECLARATIONS).expect(204);
    await author.post(`/submissions/${id}/submit`).send({ checklist: FULL_CHECKLIST }).expect(200);

    // The editor enrols in MFA on first sign-in, then screens.
    const editor = await login(t, editorUser);
    const setup = await editor.post('/auth/mfa/setup').expect(200);
    await editor.post('/auth/mfa/enable').send({ code: authenticator.generate(setup.body.secret) }).expect(204);
    await sendToReview(editor, id);

    // Two reviewers, both review.
    const reviewers = [await reviewer(t), await reviewer(t)];

    for (const r of reviewers) {
      const a = await invite(editor, id, r.user.id);
      await r.agent.post(`/reviewer/assignments/${a}/respond`).send({ accept: true }).expect(204);
      await r.agent.post(`/reviewer/assignments/${a}/report`).send(REPORT).expect(204);

    }

    // Decide: minor revision.
    await editor.post(`/editorial/submissions/${id}/decisions`).send({ decision: 'minor_revision', letter_to_author: LETTER }).expect(204);

    // Revise and resubmit; the same reviewers come back.
    for (const kind of ['revision', 'response_to_reviewers']) {
      await author.post(`/submissions/${id}/files`).field('kind', kind).attach('file', await makeDocx(), `${kind}.docx`).expect(201);
    }
    await author.post(`/submissions/${id}/resubmit`).expect(200);
    const round2 = (await editor.get(`/editorial/submissions/${id}`)).body.assignments
      .filter((a: { round_number: number }) => a.round_number === 2)
      .map((a: { id: string; reviewer_id: string }) => a);
    for (const r of reviewers) {
      const a = round2.find((x: { reviewer_id: string }) => x.reviewer_id === r.user.id).id;
      await r.agent.post(`/reviewer/assignments/${a}/respond`).send({ accept: true }).expect(204);
      await r.agent.post(`/reviewer/assignments/${a}/report`).send({ ...REPORT, recommendation: 'accept' }).expect(204);
    }

    // Similarity re-run on the revision, then accept.
    await editor.put(`/editorial/submissions/${id}/similarity`).send({ total: 7, max_source: 2 }).expect(204);
    await editor.post(`/editorial/submissions/${id}/decisions`).send({ decision: 'accept', letter_to_author: LETTER }).expect(204);

    const final = await author.get(`/submissions/${id}`).expect(200);
    expect(final.body.stage).toBe('accepted');
    expect(final.body.decisions.map((d: { decision: string }) => d.decision)).toEqual(['minor_revision', 'accept']);
    expect(final.body.reviews).toHaveLength(4);

    // Every step, in order, each with an actor (or the system) and a time.
    const { rows } = await t.db.query<{ action: string; actor_id: string | null; occurred_at: Date }>(
      `SELECT action, actor_id, occurred_at FROM audit_events WHERE subject_type = 'submission' AND subject_id = $1 ORDER BY id`,
      [id],
    );
    const actions = rows.map((r) => r.action);
    expect(actions).toEqual([
      'submission.created',
      'submission.metadata_updated',
      'file.uploaded',
      'file.uploaded',
      'submission.declarations_updated',
      'submission.submitted',
      'screening.similarity_recorded',
      'decision.send_to_review',
      'review.invited',
      'review.accepted',
      'review.submitted',
      'review.invited',
      'review.accepted',
      'review.submitted',
      'decision.minor_revision',
      'file.uploaded',
      'file.uploaded',
      'submission.resubmitted',
      'review.invited',
      'review.invited',
      'review.accepted',
      'review.submitted',
      'review.accepted',
      'review.submitted',
      'screening.similarity_recorded',
      'decision.accept',
    ]);
    // Only the automatic re-invitations are system actions.
    expect(rows.filter((r) => r.actor_id === null).map((r) => r.action)).toEqual(['review.invited', 'review.invited']);
    expect(rows.every((r) => r.occurred_at instanceof Date)).toBe(true);

  });
});
