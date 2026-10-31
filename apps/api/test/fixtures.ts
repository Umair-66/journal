import type TestAgent from 'supertest/lib/agent';
import { SUBMISSION_CHECKLIST, type ContributorInput } from '@jbi/shared';
import { makeDocx, PDF_BYTES } from './docx';
import { draftBody, randomOrcid, sectionId, type TestApp, type TestUser, uniqueEmail } from './helpers';

export const FULL_CHECKLIST = Object.fromEntries(Object.keys(SUBMISSION_CHECKLIST).map((k) => [k, true]));

export const DECLARATIONS = {
  cover_letter: 'We submit this original work for consideration.',
  conflict_statement: 'The authors declare no competing interests.',
  funding_statement: 'Funded by Grant 42 of the Example Foundation.',
  data_statement: 'Sequence data: NCBI SRA PRJNA000000.',
  ethics_approval: 'Not applicable.',
  biosafety_approval: 'Not applicable.',
  ai_disclosure: 'No generative AI was used.',
};

export function contributor(overrides: Partial<ContributorInput> = {}): ContributorInput {
  return {
    given_name: 'Bilal',
    family_name: 'Ahmed',
    email: uniqueEmail('coauthor'),
    affiliation: 'Pakistan Agricultural Research Council',
    country: 'PK',
    orcid: randomOrcid(),
    is_corresponding: false,
    ...overrides,
  };
}

export interface DraftOptions {
  section?: string;
  articleType?: string;
  contributors?: ContributorInput[];
  author?: TestUser;
  abstract?: string;
}

// Walks the five wizard steps for `author` (signed in as `agent`) and returns
// the draft id, without submitting.
export async function draft(t: TestApp, agent: TestAgent, author: TestUser, options: DraftOptions = {}) {
  const created = await agent
    .post('/submissions')
    .send(await draftBody(t.db, await sectionId(t.db, options.section), options.articleType ?? 'research_article'))
    .expect(201);
  const id: string = created.body.id;

  await agent
    .put(`/submissions/${id}/metadata`)
    .send({
      title: 'Drought tolerance loci in Pakistani wheat landraces',
      abstract: options.abstract ?? 'We mapped drought tolerance loci across 300 landraces.',
      keywords: ['wheat', 'drought', 'GWAS'],
      contributors: options.contributors ?? [
        {
          given_name: author.given_name,
          family_name: author.family_name,
          email: author.email,
          affiliation: author.affiliation,
          country: 'PK',
          orcid: author.orcid,
          is_corresponding: true,
        },
        contributor(),
      ],
    })
    .expect(204);

  await agent
    .post(`/submissions/${id}/files`)
    .field('kind', 'manuscript_anonymised')
    .attach('file', await makeDocx({ author: `${author.given_name} ${author.family_name}` }), 'manuscript.docx')
    .expect(201);
  await agent
    .post(`/submissions/${id}/files`)
    .field('kind', 'title_page')
    .attach('file', PDF_BYTES, 'title-page.pdf')
    .expect(201);
  await agent.put(`/submissions/${id}/declarations`).send(DECLARATIONS).expect(204);
  return id;
}

export async function submitted(t: TestApp, agent: TestAgent, author: TestUser, options: DraftOptions = {}) {
  const id = await draft(t, agent, author, options);
  const res = await agent.post(`/submissions/${id}/submit`).send({ checklist: FULL_CHECKLIST }).expect(200);
  return { id, reference: res.body.reference as string };
}

// A journal with one section, its section editor, an EiC and an author whose
// manuscript has been submitted to that section.
export async function editorialWorld(t: TestApp, slug = 'environmental-science-sustainability') {
  const { createUser, login } = await import('./helpers');
  const section = await sectionId(t.db, slug);
  const editor = await createUser(t.db, { roles: [{ role: 'section_editor', section_id: section }], mfa: true });
  const editorAgent = await login(t, editor);
  const author = await createUser(t.db);
  const authorAgent = await login(t, author);
  const { id, reference } = await submitted(t, authorAgent, author, { section: slug });
  return { section, editor, editorAgent, author, authorAgent, id, reference };
}

// Records a passing similarity check and sends the submission to review.
export async function sendToReview(editorAgent: TestAgent, id: string) {
  await editorAgent.put(`/editorial/submissions/${id}/similarity`).send({ total: 8, max_source: 2 }).expect(204);
  await editorAgent.post(`/editorial/submissions/${id}/send-to-review`).expect(204);
}

export async function reviewer(t: TestApp, options: Parameters<typeof import('./helpers').createUser>[1] = {}) {
  const { createUser, login } = await import('./helpers');
  const user = await createUser(t.db, {
    roles: ['reviewer'],
    reviewing_interests: ['drought tolerance', 'wheat physiology'],
    ...options,
  });
  return { user, agent: await login(t, user) };
}

export async function invite(editorAgent: TestAgent, submissionId: string, reviewerId: string): Promise<string> {
  const res = await editorAgent
    .post(`/editorial/submissions/${submissionId}/assignments`)
    .send({ reviewer_id: reviewerId })
    .expect(201);
  return res.body.id;
}

export const REPORT = {
  originality: 4,
  design_soundness: 3,
  statistics: 3,
  conclusions: 4,
  clarity: 4,
  recommendation: 'minor_revision',
  author_comments: 'Sound design. Please report the number of replicates per environment.',
  editor_comments: 'Competent but incremental; I would not object to acceptance after revision.',
  conflict_declared: false,
};

// A submission under review with two reviewers who have both accepted and
// submitted reports in the current round.
export async function reviewed(
  t: TestApp,
  options: { reviewerOverrides?: Parameters<typeof reviewer>[1][]; reports?: Record<string, unknown>[] } = {},
) {
  const w = await editorialWorld(t);
  await sendToReview(w.editorAgent, w.id);
  const reviewers = [];
  for (let i = 0; i < 2; i++) {
    const r = await reviewer(t, options.reviewerOverrides?.[i] ?? {});
    const assignment = await invite(w.editorAgent, w.id, r.user.id);
    await r.agent.post(`/reviewer/assignments/${assignment}/respond`).send({ accept: true }).expect(204);
    await r.agent
      .post(`/reviewer/assignments/${assignment}/report`)
      .send({ ...REPORT, ...(options.reports?.[i] ?? {}) })
      .expect(204);
    reviewers.push({ ...r, assignment });
  }
  return { ...w, reviewers };
}

// Text drawn in an uncompressed pdfkit PDF: the hex strings inside TJ/Tj
// operators, decoded as Latin-1 and joined per operator.
export function pdfText(pdf: Buffer): string {
  const source = pdf.toString('latin1');
  const lines: string[] = [];
  for (const match of source.matchAll(/\[((?:<[0-9a-fA-F]*>|[\s\-\d.])*)\]\s*TJ|<([0-9a-fA-F]*)>\s*Tj/g)) {
    const body = match[1] ?? `<${match[2]}>`;
    lines.push(
      [...body.matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => Buffer.from(h[1]!, 'hex').toString('latin1')).join(''),
    );
  }
  return lines.join('\n');
}
