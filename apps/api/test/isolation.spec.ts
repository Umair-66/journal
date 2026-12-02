import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeDocx } from './docx';
import { contributor, DECLARATIONS, FULL_CHECKLIST, invite, REPORT, reviewer, sendToReview } from './fixtures';
import { createTestApp, createUser, draftBody, login, sectionId, type TestApp, uniqueEmail } from './helpers';

// CLAUDE.md rule 2: identity is a property of the view. These tests walk every
// key and every string value of the payloads and assert that nothing
// identifying the other party is present — not just the obvious fields.

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

interface Walked {
  keys: Set<string>;
  values: string[];
}

function walk(value: unknown, out: Walked = { keys: new Set(), values: [] }): Walked {
  if (Array.isArray(value)) value.forEach((v) => walk(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.keys.add(k);
      walk(v, out);
    }
  } else if (typeof value === 'string') out.values.push(value.toLowerCase());
  return out;
}

function assertAbsent(payload: unknown, forbiddenKeys: string[], forbiddenValues: string[]) {
  const { keys, values } = walk(payload);
  expect([...keys].filter((k) => forbiddenKeys.includes(k))).toEqual([]);
  const leaks = forbiddenValues.filter((needle) => values.some((v) => v.includes(needle.toLowerCase())));
  expect(leaks).toEqual([]);
}

// A fully worked case with distinctive, searchable identities on both sides.
// With extras (Phase 1R): the first reviewer attaches a file carrying their
// name, an editor writes a note, and the attachment is forwarded after the
// decision.
async function scenario(extras = false) {
  const section = await sectionId(t.db, 'agricultural-plant-sciences');
  const editor = await createUser(t.db, { roles: [{ role: 'section_editor', section_id: section }], mfa: true });
  const editorAgent = await login(t, editor);

  const author = await createUser(t.db, {
    given_name: 'Zarmina',
    family_name: 'Qizilbash',
    affiliation: 'Quaid-i-Azam Institute of Cotton Genetics',
  });
  const authorAgent = await login(t, author);
  const coAuthor = contributor({
    given_name: 'Xerxes',
    family_name: 'Vandermolen',
    email: uniqueEmail('xerxes.vandermolen'),
    affiliation: 'Wageningen Plant Breeding Unit',
  });

  const created = await authorAgent
    .post('/submissions')
    .send(await draftBody(t.db, section, 'research_article'))
    .expect(201);
  const id: string = created.body.id;
  await authorAgent
    .put(`/submissions/${id}/metadata`)
    .send({
      title: 'Heat tolerance in upland cotton',
      abstract: 'We screened 400 accessions under field heat stress.',
      keywords: ['cotton', 'heat', 'breeding'],
      contributors: [
        {
          given_name: author.given_name,
          family_name: author.family_name,
          email: author.email,
          affiliation: author.affiliation,
          country: 'PK',
          orcid: author.orcid,
          is_corresponding: true,
        },
        coAuthor,
      ],
    })
    .expect(204);
  await authorAgent
    .post(`/submissions/${id}/files`)
    .field('kind', 'manuscript_anonymised')
    .attach('file', await makeDocx({ author: 'Zarmina Qizilbash', company: 'Quaid-i-Azam Institute' }), 'Qizilbash_cotton_v3.docx')
    .expect(201);
  await authorAgent
    .post(`/submissions/${id}/files`)
    .field('kind', 'title_page')
    .attach('file', await makeDocx({ body: 'Zarmina Qizilbash, Xerxes Vandermolen' }), 'Qizilbash_title_page.docx')
    .expect(201);
  await authorAgent
    .put(`/submissions/${id}/declarations`)
    .send({
      ...DECLARATIONS,
      cover_letter: 'Dear Editor, Dr Qizilbash submits this work.',
      funding_statement: 'Funded by the Vandermolen Foundation grant VF-77.',
    })
    .expect(204);
  const submitted = await authorAgent.post(`/submissions/${id}/submit`).send({ checklist: FULL_CHECKLIST }).expect(200);
  await sendToReview(editorAgent, id);

  const reviewers = [];
  const names = [
    { given_name: 'Ophelia', family_name: 'Thistlewood', affiliation: 'Rothamsted Wheat Unit', email: uniqueEmail('o.thistlewood') },
    { given_name: 'Lazarus', family_name: 'Okonkwo-Brandt', affiliation: 'CIMMYT Texcoco', email: uniqueEmail('l.okonkwo') },
  ];
  for (const [i, n] of names.entries()) {
    const r = await reviewer(t, n);
    const assignment = await invite(editorAgent, id, r.user.id);
    await r.agent.post(`/reviewer/assignments/${assignment}/respond`).send({ accept: true }).expect(204);
    if (extras && i === 0) {
      await r.agent
        .post(`/reviewer/assignments/${assignment}/attachment`)
        .attach('file', await makeDocx({ author: `${n.given_name} ${n.family_name}`, company: n.affiliation }), `${n.family_name}_annotated.docx`)
        .expect(204);
    }
    await r.agent
      .post(`/reviewer/assignments/${assignment}/report`)
      .send({
        ...REPORT,
        author_comments: `Reviewer ${i + 1} public comment: replicate the heat trial.`,
        editor_comments: `CONFIDENTIAL-${i}: I know this group's work well.`,
        conflict_declared: i === 1,
        conflict_detail: i === 1 ? `SECRET-COI-${i}: former colleague of a co-author` : undefined,
      })
      .expect(204);
    reviewers.push({ ...r, assignment });
  }

  await editorAgent
    .post(`/editorial/submissions/${id}/decisions`)
    .send({
      decision: 'major_revision',
      letter_to_author: 'Dear author, please revise. Reviewer 1: replicate the heat trial. Reviewer 2: as above.',
      internal_note: 'INTERNAL-NOTE: Okonkwo-Brandt declared a COI.',
    })
    .expect(204);
  if (extras) {
    await editorAgent.post(`/editorial/submissions/${id}/notes`).send({ body: 'EDITOR-NOTE-1R: Thistlewood is quick but harsh.' }).expect(201);
    await editorAgent.post(`/editorial/assignments/${reviewers[0]!.assignment}/attachment/forward`).expect(204);
  }

  return { id, reference: submitted.body.reference as string, editor, author, authorAgent, coAuthor, reviewers };
}

const CONTRIBUTOR_KEYS = [
  'contributors',
  'given_name',
  'family_name',
  'email',
  'affiliation',
  'orcid',
  'country',
  'submitter_id',
  'user_id',
  'cover_letter',
  'conflict_statement',
  'funding_statement',
  'data_statement',
  'ethics_approval',
  'biosafety_approval',
  'ai_disclosure',
  'declarations',
  'original_name',
  'reference',
  'is_in_house',
];

const REVIEWER_KEYS = [
  'reviewer_id',
  'reviewer_ids',
  'assigned_by',
  'assignments',
  'assignment_id',
  'editor_comments',
  'conflict_declared',
  'conflict_detail',
  'internal_note',
  'decided_by',
  'recommendation',
  'originality',
  'design_soundness',
  'statistics',
  'conclusions',
  'clarity',
  'invited_at',
  'responded_at',
];

describe('reviewer payload', () => {
  it('contains no contributor field and no contributor value, anywhere', async () => {
    const s = await scenario();
    const authorValues = [
      'Zarmina',
      'Qizilbash',
      s.author.email,
      s.author.orcid,
      'Quaid-i-Azam',
      'Xerxes',
      'Vandermolen',
      s.coAuthor.email,
      s.coAuthor.orcid,
      'Wageningen',
      s.reference,
      s.author.id,
    ];

    for (const [i, r] of s.reviewers.entries()) {
      const view = await r.agent.get(`/reviewer/assignments/${r.assignment}`).expect(200);
      const list = await r.agent.get('/reviewer/assignments').expect(200);
      // The reviewer's own report is theirs to see; the other reviewer's
      // identity is not.
      const other = s.reviewers[1 - i]!;
      for (const payload of [view.body, list.body]) {
        assertAbsent(payload, CONTRIBUTOR_KEYS, [
          ...authorValues,
          other.user.given_name,
          other.user.family_name,
          other.user.email,
          other.assignment,
          `CONFIDENTIAL-${1 - i}`,
        ]);
      }
      // Files are listed under neutral names; the title page never appears.
      expect(view.body.files.map((f: { name: string; kind: string }) => [f.kind, f.name])).toEqual([
        ['manuscript_anonymised', 'manuscript-round-1.docx'],
      ]);
    }
  });

  it('serves the reviewer a manuscript with no author in its document properties', async () => {
    const s = await scenario();
    const r = s.reviewers[0]!;
    const view = await r.agent.get(`/reviewer/assignments/${r.assignment}`).expect(200);
    const { url } = (await r.agent.get(`/reviewer/assignments/${r.assignment}/files/${view.body.files[0].id}/url`).expect(200))
      .body;
    const { bucket, key } = t.storage.keyFromUrl(url);
    const { allDocxText } = await import('./docx');
    const text = await allDocxText(await t.storage.get(bucket, key));
    expect(text).not.toContain('Qizilbash');
    expect(text).not.toContain('Quaid-i-Azam');
  });

  it('refuses the title page and unscrubbed files to a reviewer (403)', async () => {
    const s = await scenario();
    const r = s.reviewers[0]!;
    const files = await t.db.query<{ public_id: string; kind: string }>(
      'SELECT public_id, kind FROM submission_files WHERE submission_id = $1',
      [s.id],
    );
    const titlePage = files.rows.find((f) => f.kind === 'title_page')!;
    await r.agent.get(`/reviewer/assignments/${r.assignment}/files/${titlePage.public_id}/url`).expect(403);

    // Even a manuscript, if its scrub has not been recorded.
    const manuscript = files.rows.find((f) => f.kind === 'manuscript_anonymised')!;
    await t.db.query('UPDATE submission_files SET metadata_scrubbed_at = NULL WHERE public_id = $1', [manuscript.public_id]);
    await r.agent.get(`/reviewer/assignments/${r.assignment}/files/${manuscript.public_id}/url`).expect(403);
    const view = await r.agent.get(`/reviewer/assignments/${r.assignment}`).expect(200);
    expect(view.body.files).toEqual([]);
  });

  it('gives no files to a reviewer who has not accepted (403)', async () => {
    const section = await sectionId(t.db, 'biomedical-science-diagnostics');
    const editor = await createUser(t.db, { roles: [{ role: 'section_editor', section_id: section }], mfa: true });
    const editorAgent = await login(t, editor);
    const author = await createUser(t.db);
    const { submitted } = await import('./fixtures');
    const { id } = await submitted(t, await login(t, author), author, { section: 'biomedical-science-diagnostics' });
    await sendToReview(editorAgent, id);
    const r = await reviewer(t);
    const assignment = await invite(editorAgent, id, r.user.id);
    const view = await r.agent.get(`/reviewer/assignments/${assignment}`).expect(200);
    expect(view.body.files).toEqual([]);
    const file = await t.db.one<{ public_id: string }>(
      `SELECT public_id FROM submission_files WHERE submission_id = $1 AND kind = 'manuscript_anonymised'`,
      [id],
    );
    await r.agent.get(`/reviewer/assignments/${assignment}/files/${file!.public_id}/url`).expect(403);
  });
});

describe('author payload', () => {
  it('contains no reviewer field and no reviewer value, anywhere', async () => {
    const s = await scenario();
    const view = await s.authorAgent.get(`/submissions/${s.id}`).expect(200);
    const list = await s.authorAgent.get('/submissions').expect(200);

    const reviewerValues = s.reviewers.flatMap((r) => [
      r.user.given_name,
      r.user.family_name,
      r.user.email,
      r.user.orcid,
      r.user.affiliation,
      r.user.id,
      r.assignment,
    ]);
    for (const payload of [view.body, list.body]) {
      assertAbsent(payload, REVIEWER_KEYS, [
        ...reviewerValues,
        'CONFIDENTIAL-0',
        'CONFIDENTIAL-1',
        'SECRET-COI',
        'INTERNAL-NOTE',
        s.editor.family_name,
        s.editor.email,
      ]);
    }

    // What the author does see: both reviewers' comments for the author,
    // numbered, once the decision is made.
    expect(view.body.reviews).toEqual([
      { round_number: 1, reviewer: 'Reviewer 1', comments: 'Reviewer 1 public comment: replicate the heat trial.' },
      { round_number: 1, reviewer: 'Reviewer 2', comments: 'Reviewer 2 public comment: replicate the heat trial.' },
    ]);
  });

  it('withholds reviewer comments until the editor has decided', async () => {
    const { reviewed } = await import('./fixtures');
    const w = await reviewed(t);
    const view = await w.authorAgent.get(`/submissions/${w.id}`).expect(200);
    expect(view.body.reviews).toEqual([]);
    expect(JSON.stringify(view.body)).not.toContain('replicates per environment');
  });

  it('sends the author no email that names a reviewer', async () => {
    const s = await scenario();
    const mail = t.mail.to(s.author.email).map((m) => m.raw).join('\n');
    for (const r of s.reviewers) {
      expect(mail).not.toContain(r.user.family_name);
      expect(mail).not.toContain(r.user.email);
    }
    expect(mail).not.toContain('CONFIDENTIAL');
    expect(mail).not.toContain('INTERNAL-NOTE');
  });

  it('sends reviewers no email that names an author', async () => {
    const s = await scenario();
    for (const r of s.reviewers) {
      const mail = t.mail.to(r.user.email).map((m) => m.raw).join('\n');
      expect(mail).not.toContain('Qizilbash');
      expect(mail).not.toContain('Vandermolen');
      expect(mail).not.toContain(s.reference);
    }
  });
});

describe('Phase 1R: notes and review attachments', () => {
  it('reviewer payloads carry no note, no contributor value, and nothing of another reviewer’s attachment', async () => {
    const s = await scenario(true);
    for (const [i, r] of s.reviewers.entries()) {
      const other = s.reviewers[1 - i]!;
      const view = await r.agent.get(`/reviewer/assignments/${r.assignment}`).expect(200);
      const list = await r.agent.get('/reviewer/assignments').expect(200);
      for (const payload of [view.body, list.body]) {
        assertAbsent(payload, [...CONTRIBUTOR_KEYS, 'notes', 'body'], [
          'Zarmina', 'Qizilbash', 'Xerxes', 'Vandermolen', s.reference,
          'EDITOR-NOTE-1R', other.user.family_name, `${other.user.family_name}_annotated`,
        ]);
      }
      // Only the reviewer who attached a file sees one, under a neutral name.
      expect(view.body.attachment).toEqual(i === 0 ? { name: 'review-attachment-round-1.docx', size_bytes: expect.any(Number) } : null);
    }
  });

  it('author payloads carry no note and no reviewer identity — the forwarded attachment included', async () => {
    const s = await scenario(true);
    const view = await s.authorAgent.get(`/submissions/${s.id}`).expect(200);
    const list = await s.authorAgent.get('/submissions').expect(200);
    const reviewerValues = s.reviewers.flatMap((r) => [r.user.given_name, r.user.family_name, r.user.email, r.user.affiliation, r.user.id, r.assignment]);
    for (const payload of [view.body, list.body]) {
      // original_name stays allowed: the author's own files carry theirs.
      assertAbsent(payload, [...REVIEWER_KEYS, 'notes'], [
        ...reviewerValues, 'EDITOR-NOTE-1R', 'INTERNAL-NOTE', 'annotated', s.editor.family_name,
      ]);
    }
    expect(view.body.reviews[0].attachment.name).toBe('reviewer-1-round-1-attachment.docx');

    // And the file itself: the reviewer's name is gone from its properties.
    const { url } = (await s.authorAgent.get(`/submissions/${s.id}/files/${view.body.reviews[0].attachment.id}/url`).expect(200)).body;
    const { bucket, key } = t.storage.keyFromUrl(url);
    const { allDocxText } = await import('./docx');
    const text = await allDocxText(await t.storage.get(bucket, key));
    expect(text).not.toContain('Thistlewood');
    expect(text).not.toContain('Rothamsted');
  });
});

describe('email headers', () => {
  it('sends every message from noreply@jbi.example with no Reply-To, Sender or copies', async () => {
    await scenario();
    expect(t.mail.sent.length).toBeGreaterThan(10);
    for (const message of t.mail.sent) {
      const headers = message.raw.split(/\r?\n\r?\n/)[0]!;
      expect(headers).toMatch(/^From: Journal of Bioscience Integration <noreply@jbi\.example>$/m);
      expect(headers).not.toMatch(/^Reply-To:/im);
      expect(headers).not.toMatch(/^Sender:/im);
      expect(headers).not.toMatch(/^(Cc|Bcc):/im);
      expect(headers.match(/^To: .*$/m)?.[0].split(',')).toHaveLength(1);
    }
  });
});
