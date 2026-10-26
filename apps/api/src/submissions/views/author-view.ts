import { Injectable } from '@nestjs/common';
import type {
  ArticleType,
  ContributorView,
  DecisionKind,
  SubmissionFileView,
  SubmissionStage,
} from '@agriome/shared';
import { Database } from '../../db/database';
import type { SubmissionRow } from '../access.service';
import { FilesService, toFileView } from '../files.service';

// What an author sees of their own submission.
//
// Identity is a property of the view (CLAUDE.md rule 2). This serializer is
// an allowlist: every field is named here, and reviewer identity — names,
// emails, ids, assignment ids, invitation dates, editor-only comments,
// conflict declarations, scores — is never selected. A JSON-walk test
// (test/isolation.spec.ts) proves it.
export interface AuthorSubmissionView {
  id: string;
  reference: string | null;
  stage: SubmissionStage;
  section: { id: number; title: string };
  article_type: ArticleType;
  title: string;
  abstract: string;
  keywords: string[];
  current_round: number;
  submitted_at: string | null;
  contributors: ContributorView[];
  declarations: Record<string, string | null>;
  files: SubmissionFileView[];
  missing: string[];
  decisions: { round_number: number; decision: DecisionKind; letter_to_author: string; decided_at: string }[];
  // Comments the reviewers wrote for the author, released once the editor has
  // decided on that round. "Reviewer 1", "Reviewer 2" — numbered per round.
  reviews: { round_number: number; reviewer: string; comments: string }[];
  // Copyedits and proofs sent to the author, newest last.
  production: {
    id: string;
    stage: 'copyediting' | 'proofreading';
    version: number;
    file_id: string;
    file_name: string;
    uploaded_at: string;
    note: string | null;
    author_response: 'approved' | 'changes_requested' | null;
    author_comment: string | null;
    editor_signed_off: boolean;
  }[];
  article: { doi: string | null; slug: string; published_at: string | null } | null;
}

@Injectable()
export class AuthorViewService {
  constructor(
    private readonly db: Database,
    private readonly files: FilesService,
  ) {}

  async build(s: SubmissionRow, missing: string[]): Promise<AuthorSubmissionView> {
    const section = await this.db.one<{ id: number; title: string }>(
      'SELECT id, title FROM sections WHERE id = $1',
      [s.section_id],
    );
    const { rows: contributors } = await this.db.query<ContributorView>(
      `SELECT given_name, family_name, email, affiliation, country, orcid, is_corresponding
         FROM contributors WHERE submission_id = $1 ORDER BY sort_order`,
      [s.id],
    );
    const { rows: decisions } = await this.db.query<{
      round_number: number;
      decision: DecisionKind;
      letter_to_author: string;
      decided_at: Date;
    }>(
      `SELECT r.round_number, d.decision, d.letter_to_author, d.decided_at
         FROM editorial_decisions d JOIN submission_rounds r ON r.id = d.round_id
        WHERE d.submission_id = $1 AND d.decision <> 'send_to_review'
        ORDER BY d.decided_at`,
      [s.id],
    );
    const { rows: reviews } = await this.db.query<{ round_number: number; n: string; author_comments: string }>(
      `SELECT r.round_number,
              row_number() OVER (PARTITION BY r.id ORDER BY a.id) AS n,
              rep.author_comments
         FROM review_reports rep
         JOIN review_assignments a ON a.id = rep.assignment_id
         JOIN submission_rounds r ON r.id = a.round_id
        WHERE a.submission_id = $1
          AND EXISTS (SELECT 1 FROM editorial_decisions d
                       WHERE d.round_id = r.id
                         AND d.decision IN ('accept', 'minor_revision', 'major_revision', 'reject'))
        ORDER BY r.round_number, n`,
      [s.id],
    );

    const { rows: production } = await this.db.query<{
      id: string; stage: 'copyediting' | 'proofreading'; version: number; file_id: string; file_name: string;
      uploaded_at: Date; note: string | null; author_response: 'approved' | 'changes_requested' | null;
      author_comment: string | null; editor_signed_off_at: Date | null;
    }>(
      `SELECT p.public_id AS id, p.stage, p.version, f.public_id AS file_id, f.original_name AS file_name, p.uploaded_at,
              p.note, p.author_response, p.author_comment, p.editor_signed_off_at
         FROM production_rounds p JOIN submission_files f ON f.id = p.file_id
        WHERE p.submission_id = $1 ORDER BY p.stage, p.version`,
      [s.id],
    );
    const article = await this.db.one<{ doi: string | null; slug: string; published_at: Date | null }>(
      'SELECT doi, slug, published_at FROM articles WHERE submission_id = $1',
      [s.id],
    );

    return {
      id: s.id,
      reference: s.reference,
      stage: s.stage,
      section: { id: section!.id, title: section!.title },
      article_type: s.article_type,
      title: s.title,
      abstract: s.abstract,
      keywords: s.keywords,
      current_round: s.current_round,
      submitted_at: s.submitted_at?.toISOString() ?? null,
      contributors,
      declarations: {
        cover_letter: s.cover_letter,
        conflict_statement: s.conflict_statement,
        funding_statement: s.funding_statement,
        data_statement: s.data_statement,
        ethics_approval: s.ethics_approval,
        biosafety_approval: s.biosafety_approval,
        ai_disclosure: s.ai_disclosure,
      },
      files: (await this.files.list(s.id)).map(toFileView),
      missing,
      decisions: decisions.map((d) => ({
        round_number: d.round_number,
        decision: d.decision,
        letter_to_author: d.letter_to_author,
        decided_at: d.decided_at.toISOString(),
      })),
      reviews: reviews.map((r) => ({
        round_number: r.round_number,
        reviewer: `Reviewer ${r.n}`,
        comments: r.author_comments,
      })),
      production: production.map((p) => ({
        id: p.id,
        stage: p.stage,
        version: p.version,
        file_id: p.file_id,
        file_name: p.file_name,
        uploaded_at: p.uploaded_at.toISOString(),
        note: p.note,
        author_response: p.author_response,
        author_comment: p.author_comment,
        editor_signed_off: p.editor_signed_off_at !== null,
      })),
      article: article
        ? { doi: article.doi, slug: article.slug, published_at: article.published_at?.toISOString() ?? null }
        : null,
    };
  }
}
