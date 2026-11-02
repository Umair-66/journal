import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REFERENCE_PATTERN } from '@jbi/shared';
import { allDocxText, makeDocx, PDF_BYTES, PNG_BYTES } from './docx';
import { contributor, DECLARATIONS, draft, FULL_CHECKLIST, submitted } from './fixtures';
import { auditActions, createTestApp, createUser, draftBody, loginAs, sectionId, type TestApp } from './helpers';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

describe('the five-step wizard', () => {
  it('takes a manuscript from draft to submitted, end to end', async () => {
    const { user, agent } = await loginAs(t);
    const editor = await createUser(t.db, {
      roles: [{ role: 'section_editor', section_id: await sectionId(t.db) }],
      mfa: true,
    });
    const coAuthor = contributor();
    const id = await draft(t, agent, user, {
      contributors: [
        {
          given_name: user.given_name,
          family_name: user.family_name,
          email: user.email,
          affiliation: user.affiliation,
          country: 'PK',
          orcid: user.orcid,
          is_corresponding: true,
        },
        coAuthor,
      ],
    });
    expect(id).toMatch(UUID);

    const before = await agent.get(`/submissions/${id}`).expect(200);
    expect(before.body.stage).toBe('incomplete');
    expect(before.body.reference).toBeNull();
    expect(before.body.missing).toEqual([]);

    const res = await agent.post(`/submissions/${id}/submit`).send({ checklist: FULL_CHECKLIST }).expect(200);
    expect(res.body.reference).toMatch(REFERENCE_PATTERN);

    const after = await agent.get(`/submissions/${id}`).expect(200);
    expect(after.body.stage).toBe('submitted');
    expect(after.body.reference).toBe(res.body.reference);
    expect(after.body.files.every((f: { round_number: number }) => f.round_number === 1)).toBe(true);
    expect(after.body.files.every((f: { id: string }) => UUID.test(f.id))).toBe(true);

    expect(t.mail.to(user.email).at(-1)?.subject).toBe(`Submission received: ${res.body.reference}`);
    expect(t.mail.to(coAuthor.email).at(-1)?.subject).toBe(`You are listed as an author on ${res.body.reference}`);
    expect(t.mail.to(editor.email).at(-1)?.subject).toContain('New submission received');

    expect(await auditActions(t.db, id)).toEqual([
      'submission.created',
      'submission.metadata_updated',
      'file.uploaded',
      'file.uploaded',
      'submission.declarations_updated',
      'submission.submitted',
    ]);
  });

  it('refuses to submit an incomplete draft and lists what is missing', async () => {
    const { agent } = await loginAs(t);
    const created = await agent
      .post('/submissions')
      .send(await draftBody(t.db, await sectionId(t.db), 'review'))
      .expect(201);
    const res = await agent
      .post(`/submissions/${created.body.id}/submit`)
      .send({ checklist: FULL_CHECKLIST })
      .expect(422);
    expect(res.body.missing).toEqual([
      'title and abstract',
      'at least one author',
      'anonymised manuscript',
      'title page',
      'declarations',
    ]);
  });

  it('requires every checklist item to be confirmed', async () => {
    const { user, agent } = await loginAs(t);
    const id = await draft(t, agent, user);
    await agent
      .post(`/submissions/${id}/submit`)
      .send({ checklist: { ...FULL_CHECKLIST, scope: false } })
      .expect(400);
  });

  it('freezes the draft once submitted', async () => {
    const { user, agent } = await loginAs(t);
    const { id } = await submitted(t, agent, user);
    await agent.put(`/submissions/${id}/declarations`).send(DECLARATIONS).expect(409);
    await agent.post(`/submissions/${id}/submit`).send({ checklist: FULL_CHECKLIST }).expect(409);
  });

  it('requires a confirmed email address to start a submission (403)', async () => {
    const { agent } = await loginAs(t, { verified: false });
    const res = await agent
      .post('/submissions')
      .send(await draftBody(t.db, await sectionId(t.db), 'research_article'))
      .expect(403);
    expect(res.body.code).toBe('email_unverified');
  });

  it('requires the author role to start a submission (403)', async () => {
    const { agent } = await loginAs(t, { roles: ['reviewer'] });
    await agent
      .post('/submissions')
      .send(await draftBody(t.db, await sectionId(t.db), 'research_article'))
      .expect(403);
  });
});

describe('metadata and contributors', () => {
  async function newDraft() {
    const { user, agent } = await loginAs(t);
    const created = await agent
      .post('/submissions')
      .send(await draftBody(t.db, await sectionId(t.db), 'short_communication'))
      .expect(201);
    return { user, agent, id: created.body.id as string };
  }

  const base = {
    title: 'A title',
    abstract: 'An abstract.',
    keywords: ['a', 'b', 'c'],
  };

  it('requires an ORCID iD for every contributor', async () => {
    const { agent, id } = await newDraft();
    const { orcid: _omitted, ...noOrcid } = contributor({ is_corresponding: true });
    const res = await agent
      .put(`/submissions/${id}/metadata`)
      .send({ ...base, contributors: [noOrcid] })
      .expect(400);
    expect(res.body.issues[0].path).toBe('contributors.0.orcid');
  });

  it('rejects an ORCID iD with a bad check digit', async () => {
    const { agent, id } = await newDraft();
    await agent
      .put(`/submissions/${id}/metadata`)
      .send({ ...base, contributors: [contributor({ is_corresponding: true, orcid: '0000-0002-1825-0098' })] })
      .expect(400);
  });

  it('requires a corresponding author', async () => {
    const { agent, id } = await newDraft();
    await agent.put(`/submissions/${id}/metadata`).send({ ...base, contributors: [contributor()] }).expect(400);
  });

  it('enforces the abstract word limit for the article type', async () => {
    const { agent, id } = await newDraft();
    const res = await agent
      .put(`/submissions/${id}/metadata`)
      .send({ ...base, abstract: 'word '.repeat(151), contributors: [contributor({ is_corresponding: true })] })
      .expect(400);
    expect(res.body.issues[0].message).toContain('150 words');
  });

  it('links contributors to existing accounts by ORCID', async () => {
    const { agent, id } = await newDraft();
    const colleague = await createUser(t.db);
    await agent
      .put(`/submissions/${id}/metadata`)
      .send({
        ...base,
        contributors: [contributor({ is_corresponding: true, orcid: colleague.orcid, email: 'other@example.org' })],
      })
      .expect(204);
    const row = await t.db.one<{ user_id: string }>('SELECT user_id FROM contributors WHERE submission_id = $1', [id]);
    expect(row!.user_id).toBe(colleague.id);
  });
});

describe('files', () => {
  // What "scrubbed" means here is the double-blind rule (D-263); the journal
  // default is single-anonymised (R3), so these tests choose double-blind.
  const setModel = (m: string) => t.db.query(`UPDATE journal_settings SET value = $1 WHERE journal_id = (SELECT id FROM journals WHERE slug = 'jbi') AND key = 'review_model'`, [JSON.stringify(m)]);
  beforeAll(() => setModel('double_blind'));
  afterAll(() => setModel('single_anonymised'));

  async function newDraft() {
    const { user, agent } = await loginAs(t);
    const created = await agent
      .post('/submissions')
      .send(await draftBody(t.db, await sectionId(t.db), 'research_article'))
      .expect(201);
    return { user, agent, id: created.body.id as string };
  }

  it('scrubs the .docx before storing it and records the hash of what was stored', async () => {
    const { agent, id } = await newDraft();
    const res = await agent
      .post(`/submissions/${id}/files`)
      .field('kind', 'manuscript_anonymised')
      .attach('file', await makeDocx({ author: 'Dr Farah Siddiqui', company: 'Siddiqui Lab' }), 'paper.docx')
      .expect(201);
    expect(res.body.scrubbed).toBe(true);

    const row = await t.db.one<{
      storage_key: string;
      sha256: string;
      metadata_scrubbed_at: Date | null;
      scrub_report: { removed_parts: string[]; original_sha256: string };
    }>('SELECT * FROM submission_files WHERE public_id = $1', [res.body.id]);
    const stored = await t.storage.get(process.env.S3_BUCKET_PRIVATE!, row!.storage_key);

    expect(await allDocxText(stored)).not.toContain('Farah Siddiqui');
    expect(await allDocxText(stored)).not.toContain('Siddiqui Lab');
    expect(row!.sha256).toBe(createHash('sha256').update(stored).digest('hex'));
    expect(row!.metadata_scrubbed_at).not.toBeNull();
    expect(row!.scrub_report.removed_parts).toContain('docProps/core.xml');
    expect(row!.scrub_report.original_sha256).not.toBe(row!.sha256);
    expect(row!.storage_key).toMatch(new RegExp(`^journals/${t.jbi}/submissions/${id}/[0-9a-f-]{36}\\.docx$`));
  });

  it('stores a .docx with comments but does not mark it scrubbed', async () => {
    const { agent, id } = await newDraft();
    const res = await agent
      .post(`/submissions/${id}/files`)
      .field('kind', 'manuscript_anonymised')
      .attach('file', await makeDocx({ comments: true }), 'paper.docx')
      .expect(201);
    expect(res.body.scrubbed).toBe(false);
    const row = await t.db.one<{ metadata_scrubbed_at: Date | null; scrub_report: { residual_risks: string[] } }>(
      'SELECT * FROM submission_files WHERE public_id = $1',
      [res.body.id],
    );
    expect(row!.metadata_scrubbed_at).toBeNull();
    expect(row!.scrub_report.residual_risks).toHaveLength(1);
  });

  it('never marks a non-docx file scrubbed', async () => {
    const { agent, id } = await newDraft();
    const res = await agent
      .post(`/submissions/${id}/files`)
      .field('kind', 'figure')
      .attach('file', PNG_BYTES, 'figure-1.png')
      .expect(201);
    expect(res.body.scrubbed).toBe(false);
  });

  it('rejects a disallowed type, a disguised file, and a file kind authors may not upload', async () => {
    const { agent, id } = await newDraft();
    await agent
      .post(`/submissions/${id}/files`)
      .field('kind', 'manuscript_anonymised')
      .attach('file', PDF_BYTES, 'paper.pdf')
      .expect(422);
    await agent
      .post(`/submissions/${id}/files`)
      .field('kind', 'manuscript_anonymised')
      .attach('file', Buffer.from('plain text'), 'paper.docx')
      .expect(422);
    await agent
      .post(`/submissions/${id}/files`)
      .field('kind', 'galley_pdf')
      .attach('file', PDF_BYTES, 'galley.pdf')
      .expect(403);
    await agent
      .post(`/submissions/${id}/files`)
      .field('kind', 'revision')
      .attach('file', await makeDocx(), 'revision.docx')
      .expect(409);
  });

  it('allows one manuscript at a time; removing it allows another', async () => {
    const { agent, id } = await newDraft();
    const first = await agent
      .post(`/submissions/${id}/files`)
      .field('kind', 'manuscript_anonymised')
      .attach('file', await makeDocx(), 'a.docx')
      .expect(201);
    await agent
      .post(`/submissions/${id}/files`)
      .field('kind', 'manuscript_anonymised')
      .attach('file', await makeDocx(), 'b.docx')
      .expect(409);
    await agent.delete(`/submissions/${id}/files/${first.body.id}`).expect(204);
    await agent
      .post(`/submissions/${id}/files`)
      .field('kind', 'manuscript_anonymised')
      .attach('file', await makeDocx(), 'b.docx')
      .expect(201);
    expect(await auditActions(t.db, id)).toContain('file.removed');
  });

  it('serves files only through a signed URL that expires in 15 minutes', async () => {
    const { user, agent } = await loginAs(t);
    const { id } = await submitted(t, agent, user);
    const view = await agent.get(`/submissions/${id}`).expect(200);
    const res = await agent.get(`/submissions/${id}/files/${view.body.files[0].id}/url`).expect(200);
    expect(res.body.expires_in).toBe(900);
    expect(res.body.url).toContain('X-Amz-Expires=900');
  });

  it('cannot remove a file once it is part of a round', async () => {
    const { user, agent } = await loginAs(t);
    const { id } = await submitted(t, agent, user);
    const view = await agent.get(`/submissions/${id}`).expect(200);
    await agent.delete(`/submissions/${id}/files/${view.body.files[0].id}`).expect(409);
  });
});

describe('references', () => {
  it('numbers submissions JBI-YYYY-NNNN, consecutively within the year', async () => {
    const { user, agent } = await loginAs(t);
    const a = await submitted(t, agent, user);
    const b = await submitted(t, agent, user);
    const [, yearA, nA] = /^JBI-(\d{4})-(\d{4,})$/.exec(a.reference)!;
    const [, yearB, nB] = /^JBI-(\d{4})-(\d{4,})$/.exec(b.reference)!;
    expect(yearA).toBe(String(new Date().getUTCFullYear()));
    expect(yearB).toBe(yearA);
    expect(Number(nB)).toBe(Number(nA) + 1);
  });

  it('never hands out the same reference to concurrent submissions', async () => {
    const { user, agent } = await loginAs(t);
    const ids = await Promise.all([1, 2, 3, 4].map(() => draft(t, agent, user)));
    const results = await Promise.all(
      ids.map((id) => agent.post(`/submissions/${id}/submit`).send({ checklist: FULL_CHECKLIST })),
    );
    const refs = results.map((r) => r.body.reference);
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(new Set(refs).size).toBe(4);
  });

  it('keeps sequential ids out of URLs', async () => {
    const { agent } = await loginAs(t);
    await agent.get('/submissions/1').expect(400);
    await agent.get('/submissions/JBI-2026-0001').expect(400);
  });
});

describe('in-house flag', () => {
  it('is false for an ordinary author', async () => {
    const { user, agent } = await loginAs(t);
    const { id } = await submitted(t, agent, user);
    const row = await t.db.one<{ is_in_house: boolean }>('SELECT is_in_house FROM submissions WHERE id = $1', [id]);
    expect(row!.is_in_house).toBe(false);
  });

  it('is set when the submitter holds an editorial role', async () => {
    const { user, agent } = await loginAs(t, {
      roles: ['author', { role: 'section_editor', section_id: await sectionId(t.db, 'biomedical-science-diagnostics') }],
    });
    const { id } = await submitted(t, agent, user);
    const row = await t.db.one<{ is_in_house: boolean }>('SELECT is_in_house FROM submissions WHERE id = $1', [id]);
    expect(row!.is_in_house).toBe(true);
  });

  it('is set when a listed co-author is the Editor-in-Chief', async () => {
    const eic = await createUser(t.db, { roles: ['editor_in_chief'], mfa: true });
    const { user, agent } = await loginAs(t);
    const { id } = await submitted(t, agent, user, {
      contributors: [contributor({ is_corresponding: true }), contributor({ orcid: eic.orcid })],
    });
    const row = await t.db.one<{ is_in_house: boolean }>('SELECT is_in_house FROM submissions WHERE id = $1', [id]);
    expect(row!.is_in_house).toBe(true);
  });
});

describe('author guard', () => {
  it('answers 403 when one author requests another author’s submission, on every route', async () => {
    const owner = await loginAs(t);
    const { id } = await submitted(t, owner.agent, owner.user);
    const fileId = (await owner.agent.get(`/submissions/${id}`)).body.files[0].id;
    const draftId = await draft(t, owner.agent, owner.user);

    const intruder = await loginAs(t);
    await intruder.agent.get(`/submissions/${id}`).expect(403);
    await intruder.agent.get(`/submissions/${id}/files/${fileId}/url`).expect(403);
    await intruder.agent.put(`/submissions/${draftId}/declarations`).send(DECLARATIONS).expect(403);
    await intruder.agent
      .post(`/submissions/${draftId}/files`)
      .field('kind', 'figure')
      .attach('file', PNG_BYTES, 'x.png')
      .expect(403);
    await intruder.agent.post(`/submissions/${draftId}/submit`).send({ checklist: FULL_CHECKLIST }).expect(403);

    const list = await intruder.agent.get('/submissions').expect(200);
    expect(list.body).toEqual([]);
  });

  it('answers 401 without a session', async () => {
    const owner = await loginAs(t);
    const { id } = await submitted(t, owner.agent, owner.user);
    await t.http().get(`/submissions/${id}`).expect(401);
  });
});

describe('signed URLs from S3', () => {
  it('presigns a GET that expires after 900 seconds', async () => {
    const { S3Storage } = await import('../src/storage/storage.service');
    const { parseApiEnv } = await import('../src/config');
    const url = await new S3Storage(parseApiEnv(process.env)).signedGetUrl(
      'jbi-private',
      'submissions/x/y.docx',
      'paper.docx',
    );
    const parsed = new URL(url);
    expect(parsed.searchParams.get('X-Amz-Expires')).toBe('900');
    expect(parsed.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed.pathname).toBe('/jbi-private/submissions/x/y.docx');
  });
});

