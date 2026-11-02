import { randomUUID } from 'node:crypto';
import { articleDoi, articleSlug } from '@jbi/shared';
import type { Database } from '../src/db/database';
import { createUser, randomOrcid, sectionId } from './helpers';

// Builds published content directly in the database, for tests of the
// public portal and admin issue tools that need articles to exist without
// running the whole editorial and production flow each time.


export async function createIssue(
  db: Database,
  options: { status?: 'future' | 'in_preparation' | 'published'; scheduledFor?: string; year?: number } = {},
) {
  const volume = 100 + Math.floor(Math.random() * 800000);
  const { rows } = await db.query<{ id: number; public_id: string; volume: number; number: number }>(
    `INSERT INTO issues (journal_id, volume, number, year, status, scheduled_for, published_at)
     VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, $2, $3, $4::issue_status, $5, CASE WHEN $4::issue_status = 'published' THEN now() END)
     RETURNING id, public_id, volume, number`,
    [volume, 1, options.year ?? 2026, options.status ?? 'in_preparation', options.scheduledFor ?? '2026-12-01'],
  );
  return rows[0]!;
}

export interface ArticleOptions {
  title?: string;
  abstract?: string;
  keywords?: string[];
  authors?: { given_name: string; family_name: string; affiliation?: string }[];
  issueId?: number | null;
  issue?: { volume: number; number: number };
  position?: number;
  published?: boolean;
  articleType?: string;
  section?: string;
  galley?: boolean;
  inHouse?: boolean;
  acceptedAt?: string;
  // Two submitted reports and an accept decision (default), as the publish
  // gate requires.
  reviewed?: boolean;
  // Crossref's schema refuses the 10.XXXXX placeholder; deposit tests use 10.5555.
  doiPrefix?: string;
  // Empty by default in the schema (R5); a published fixture carries one.
  licence?: string;
}

// A submission that went all the way through, with its article row.
export async function createArticle(db: Database, options: ArticleOptions = {}) {
  const submitter = await createUser(db);
  const section = await sectionId(db, options.section ?? 'molecular-biology-genetics');
  const reference = `JBI-2099-${String(Math.floor(Math.random() * 1e6)).padStart(6, '0')}`;
  const { rows: subs } = await db.query<{ id: string }>(
    `INSERT INTO submissions (journal_id, reference, section_id, article_type, title, abstract, keywords, submitter_id, stage,
                              submitted_at, accepted_at, first_decision_at, is_in_house,
                              cover_letter, conflict_statement, funding_statement, data_statement,
                              ethics_approval, biosafety_approval, ai_disclosure)
     VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, $2, $3, $4, $5, $6, $7, $8, now() - interval '90 days', $9, now() - interval '60 days', $10,
             'Cover.', 'None declared.', 'Grant 1.', 'NCBI PRJNA1.', 'Not applicable.', 'Not applicable.', 'None.')
     RETURNING id`,
    [
      reference,
      section,
      options.articleType ?? 'research_article',
      options.title ?? 'Heat tolerance loci in wheat',
      options.abstract ?? 'We mapped heat tolerance loci.',
      options.keywords ?? ['wheat', 'heat'],
      submitter.id,
      options.published === false ? 'scheduled' : 'published',
      options.acceptedAt ?? new Date(Date.now() - 30 * 86400_000).toISOString(),
      options.inHouse ?? false,
    ],
  );
  const submissionId = subs[0]!.id;
  if (options.reviewed !== false) {
    const { rows: round } = await db.query<{ id: string }>(
      `INSERT INTO submission_rounds (journal_id, submission_id, round_number) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 1) RETURNING id`,
      [submissionId],
    );
    for (let i = 0; i < 2; i++) {
      const reviewer = await createUser(db, { roles: ['reviewer'] });
      const { rows: a } = await db.query<{ id: string }>(
        `INSERT INTO review_assignments (journal_id, submission_id, round_id, reviewer_id, assigned_by, status, response_due, review_due, completed_at)
         VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, $2, $3, $4, 'submitted', now(), now(), now()) RETURNING id`,
        [submissionId, round[0]!.id, reviewer.id, submitter.id],
      );
      await db.query(
        `INSERT INTO review_reports (journal_id, assignment_id, author_comments, recommendation) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 'Fine.', 'accept')`,
        [a[0]!.id],
      );
    }
    await db.query(
      `INSERT INTO editorial_decisions (journal_id, submission_id, round_id, decided_by, decision, letter_to_author)
       VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, $2, $3, 'accept', 'Accepted.')`,
      [submissionId, round[0]!.id, submitter.id],
    );
  }
  const authors = options.authors ?? [{ given_name: 'Ayesha', family_name: 'Malik' }];
  for (const [i, a] of authors.entries()) {
    await db.query(
      `INSERT INTO contributors (journal_id, submission_id, given_name, family_name, email, affiliation, orcid, is_corresponding, sort_order)
       VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, $2, $3, $4, $5, $6, $7, $8)`,
      [submissionId, a.given_name, a.family_name, `${randomUUID()}@example.org`, a.affiliation ?? 'UAF', randomOrcid(), i === 0, i],
    );
  }
  const issue = options.issue ?? { volume: 1, number: 1 };
  const doi = articleDoi(options.doiPrefix ?? '10.XXXXX', 'jbi', issue.volume, issue.number, Math.floor(Math.random() * 1e9));
  const id = randomUUID();
  await db.query(
    `INSERT INTO articles (journal_id, id, submission_id, issue_id, slug, doi, published_at, galley_key, issue_position, licence)
     VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      submissionId,
      options.issueId ?? null,
      articleSlug(doi),
      doi,
      options.published === false ? null : new Date(Date.now() - 86400_000),
      options.galley === false ? null : `galleys/${id}.pdf`,
      options.position ?? null,
      options.licence ?? 'CC BY 4.0',
    ],
  );
  await db.query('SELECT refresh_article_search($1)', [id]);
  return { id, submissionId, slug: articleSlug(doi), doi, reference, submitter };
}
