import { Injectable } from '@nestjs/common';
import type {
  ArticleType,
  ContributorView,
  DecisionKind,
  SubmissionFileView,
  SubmissionStage,
} from '@jbi/shared';
import { Database } from '../../db/database';
import type { SubmissionRow } from '../access.service';
import { FilesService, toFileView } from '../files.service';

// What an author sees of their own submission.
//
// Identity is a property of the view (CLAUDE.md rule 2). This serializer is
// an allowlist: every field is named here, and reviewer identity — names,
// emails, ids, assignment ids, invitation dates, editor-only comments,
// conflict declarations, scores — is never selected. Nor are editors'
// internal notes (a separate table nothing here reads) or reviewers'
// attachments, unless an editor has forwarded one. A JSON-walk test
// (test/isolation.spec.ts) proves it.

// Audit actions the author's timeline may show, and how. Only the action
// and its time are read — never the actor or the payload.
const TIMELINE_EVENTS: Record<string, string> = {
  'submission.created': 'Draft started',
  'submission.submitted': 'Submitted',
  'submission.handling_editor_assigned': 'With the handling editor',
  'decision.send_to_review': 'Sent for peer review',
  'decision.desk_reject': 'Decision: declined without external review',
  'decision.accept': 'Decision: accept',
  'decision.minor_revision': 'Decision: minor revision',
  'decision.major_revision': 'Decision: major revision',
  'decision.reject': 'Decision: reject',
  'admin.decision_overridden': 'Decision recorded',
  'submission.resubmitted': 'Revision submitted',
  'submission.withdrawn': 'Withdrawn',
  'admin.submission_withdrawn': 'Withdrawn by the journal',
  'production.started': 'In production',
  'production.copyedit_uploaded': 'Copyedited text sent to you',
  'production.proof_uploaded': 'Proof sent to you',
  'production.published_online_first': 'Published online',
};

export interface ReleasedAttachment {
  file_id: string;
  public_id: string;
  round_number: number;
  reviewer: string;
  name: string;
}
export interface AuthorSubmissionView {
  id: string;
  reference: string | null;
  stage: SubmissionStage;
  section: { id: number; title: string };
  article_type: ArticleType;
  subtopic: string | null;
  title: string;
  abstract: string;
  keywords: string[];
  current_round: number;
  submitted_at: string | null;
  withdrawn_at: string | null;
  contributors: ContributorView[];
  declarations: Record<string, string | null>;
  files: SubmissionFileView[];
  missing: string[];
  decisions: { round_number: number; decision: DecisionKind; letter_to_author: string; decided_at: string }[];
  // Comments the reviewers wrote for the author, released once the editor has
  // decided on that round. "Reviewer 1", "Reviewer 2" — numbered per round.
  // attachment: only when an editor has forwarded one.
  reviews: { round_number: number; reviewer: string; comments: string; attachment?: { id: string; name: string } }[];
  // What has happened, without who did it.
  timeline: { at: string; event: string }[];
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
      'SELECT id, title FROM sections WHERE id = $1 AND journal_id = $2',
      [s.section_id, s.journal_id],
    );
    const { rows: contributors } = await this.db.query<ContributorView>(
      `SELECT given_name, family_name, email, affiliation, country, orcid, is_corresponding
         FROM contributors WHERE submission_id = $1 AND journal_id = $2 ORDER BY sort_order`,
      [s.id, s.journal_id],
    );
    const { rows: decisions } = await this.db.query<{
      round_number: number;
      decision: DecisionKind;
      letter_to_author: string;
      decided_at: Date;
    }>(
      `SELECT r.round_number, d.decision, d.letter_to_author, d.decided_at
         FROM editorial_decisions d JOIN submission_rounds r ON r.id = d.round_id
        WHERE d.submission_id = $1 AND d.journal_id = $2 AND d.decision <> 'send_to_review'
        ORDER BY d.decided_at`,
      [s.id, s.journal_id],
    );
    const { rows: reviews } = await this.db.query<{ round_number: number; n: string; author_comments: string; assignment_id: string }>(
      `SELECT r.round_number,
              row_number() OVER (PARTITION BY r.id ORDER BY a.id) AS n,
              rep.author_comments, a.id AS assignment_id
         FROM review_reports rep
         JOIN review_assignments a ON a.id = rep.assignment_id
         JOIN submission_rounds r ON r.id = a.round_id
        WHERE a.submission_id = $1 AND a.journal_id = $2
          AND EXISTS (SELECT 1 FROM editorial_decisions d
                       WHERE d.round_id = r.id
                         AND d.decision IN ('accept', 'minor_revision', 'major_revision', 'reject'))
        ORDER BY r.round_number, n`,
      [s.id, s.journal_id],
    );

    const { rows: production } = await this.db.query<{
      id: string; stage: 'copyediting' | 'proofreading'; version: number; file_id: string; file_name: string;
      uploaded_at: Date; note: string | null; author_response: 'approved' | 'changes_requested' | null;
      author_comment: string | null; editor_signed_off_at: Date | null;
    }>(
      `SELECT p.public_id AS id, p.stage, p.version, f.public_id AS file_id, f.original_name AS file_name, p.uploaded_at,
              p.note, p.author_response, p.author_comment, p.editor_signed_off_at
         FROM production_rounds p JOIN submission_files f ON f.id = p.file_id
        WHERE p.submission_id = $1 AND p.journal_id = $2 ORDER BY p.stage, p.version`,
      [s.id, s.journal_id],
    );
    const article = await this.db.one<{ doi: string | null; slug: string; published_at: Date | null }>(
      'SELECT doi, slug, published_at FROM articles WHERE submission_id = $1 AND journal_id = $2',
      [s.id, s.journal_id],
    );
    const attachments = await this.releasedAttachments(s.journal_id, s.id);
    const { rows: events } = await this.db.query<{ occurred_at: Date; action: string }>(
      `SELECT occurred_at, action FROM audit_events
        WHERE journal_id = $3 AND subject_type = 'submission' AND subject_id = $1 AND action = ANY($2::text[])
        ORDER BY id`,
      [s.id, Object.keys(TIMELINE_EVENTS), s.journal_id],
    );
    const timeline = events.map((e) => ({ at: e.occurred_at.toISOString(), event: TIMELINE_EVENTS[e.action]! }));
    if (article?.published_at && !events.some((e) => e.action === 'production.published_online_first')) {
      timeline.push({ at: article.published_at.toISOString(), event: 'Published' });
    }

    return {
      id: s.id,
      reference: s.reference,
      stage: s.stage,
      section: { id: section!.id, title: section!.title },
      article_type: s.article_type,
      subtopic: s.subtopic,
      title: s.title,
      abstract: s.abstract,
      keywords: s.keywords,
      current_round: s.current_round,
      submitted_at: s.submitted_at?.toISOString() ?? null,
      withdrawn_at: s.withdrawn_at?.toISOString() ?? null,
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
      files: (await this.files.list(s.journal_id, s.id)).filter((f) => f.kind !== 'review_attachment').map(toFileView),
      missing,
      decisions: decisions.map((d) => ({
        round_number: d.round_number,
        decision: d.decision,
        letter_to_author: d.letter_to_author,
        decided_at: d.decided_at.toISOString(),
      })),
      reviews: reviews.map((r) => {
        const attachment = attachments.find((x) => x.assignment_id === r.assignment_id);
        return {
          round_number: r.round_number,
          reviewer: `Reviewer ${r.n}`,
          comments: r.author_comments,
          ...(attachment ? { attachment: { id: attachment.public_id, name: attachment.name } } : {}),
        };
      }),
      timeline,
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

  // Reviewer attachments the author may have: forwarded by an editor, cleared
  // of identifying properties, and from a round whose reviews are released
  // (it has a post-review decision). Named neutrally, numbered as the
  // comments are.
  async releasedAttachments(journalId: string, submissionId: string): Promise<(ReleasedAttachment & { assignment_id: string })[]> {
    const { rows } = await this.db.query<{
      assignment_id: string; file_id: string; public_id: string; original_name: string; round_number: number; n: string;
      forwarded: boolean; scrubbed: boolean;
    }>(
      `SELECT * FROM (
         SELECT a.id AS assignment_id, f.id AS file_id, f.public_id, f.original_name, r.round_number,
                row_number() OVER (PARTITION BY r.id ORDER BY a.id) AS n,
                a.attachment_forwarded_at IS NOT NULL AS forwarded, f.metadata_scrubbed_at IS NOT NULL AS scrubbed
           FROM review_reports rep
           JOIN review_assignments a ON a.id = rep.assignment_id
           JOIN submission_rounds r ON r.id = a.round_id
           LEFT JOIN submission_files f ON f.id = a.attachment_file_id
          WHERE a.submission_id = $1 AND a.journal_id = $2
            AND EXISTS (SELECT 1 FROM editorial_decisions d
                         WHERE d.round_id = r.id
                           AND d.decision IN ('accept', 'minor_revision', 'major_revision', 'reject'))
       ) x WHERE x.file_id IS NOT NULL AND x.forwarded AND x.scrubbed`,
      [submissionId, journalId],
    );
    return rows.map((r) => {
      const extension = r.original_name.includes('.') ? r.original_name.split('.').pop()!.toLowerCase() : 'bin';
      return {
        assignment_id: r.assignment_id,
        file_id: r.file_id,
        public_id: r.public_id,
        round_number: r.round_number,
        reviewer: `Reviewer ${r.n}`,
        name: `reviewer-${r.n}-round-${r.round_number}-attachment.${extension}`,
      };
    });
  }
}
