import type TestAgent from 'supertest/lib/agent';
import { SUBMISSION_CHECKLIST, type ContributorInput } from '@agriome/shared';
import { makeDocx, PDF_BYTES } from './docx';
import { randomOrcid, sectionId, type TestApp, type TestUser, uniqueEmail } from './helpers';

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
    .send({ section_id: await sectionId(t.db, options.section), article_type: options.articleType ?? 'research_article' })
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
