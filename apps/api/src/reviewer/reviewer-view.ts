import type { ArticleType, FileKind, Recommendation, ReviewStatus } from '@agriome/shared';

// What a reviewer sees of a manuscript.
//
// Identity is a property of the view (CLAUDE.md rule 2). This serializer is an
// allowlist built field by field: no contributor names, emails, affiliations,
// ORCID iDs, submitter id, cover letter or declarations (funding, ethics and
// data statements name people and institutions), no submission reference, no
// original filenames. Only files whose metadata has been scrubbed (or cleared
// by an editor), of kinds a reviewer needs, and only once the invitation is
// accepted. A JSON-walk test (test/isolation.spec.ts) proves it.

export const REVIEWER_FILE_KINDS: FileKind[] = [
  'manuscript_anonymised',
  'figure',
  'supplementary',
  'revision',
  'revised_clean',
  'revised_tracked',
  'response_to_reviewers',
];

// Statuses in which a review is being written (and a report can be submitted).
export const REVIEW_IN_PROGRESS: ReviewStatus[] = ['accepted', 'in_progress', 'overdue'];

// Statuses in which the reviewer may see and download the files: while
// reviewing, and afterwards to refer back to what they reviewed.
export const REVIEWER_CAN_DOWNLOAD: ReviewStatus[] = [...REVIEW_IN_PROGRESS, 'submitted'];

export interface ReviewerFileView {
  id: string;
  kind: FileKind;
  name: string; // neutral, e.g. "manuscript-round-1.docx"
  size_bytes: number;
  round_number: number;
}

export interface ReviewerAssignmentView {
  id: string;
  status: ReviewStatus;
  round_number: number;
  invited_at: string;
  response_due: string;
  review_due: string;
  responded_at: string | null;
  completed_at: string | null;
  manuscript: {
    title: string;
    abstract: string;
    keywords: string[];
    section: string;
    article_type: ArticleType;
  };
  files: ReviewerFileView[];
  // The reviewer's own attachment, if any — never anyone else's.
  attachment: { name: string; size_bytes: number } | null;
  report: null | {
    originality: number | null;
    design_soundness: number | null;
    statistics: number | null;
    conclusions: number | null;
    clarity: number | null;
    recommendation: Recommendation;
    author_comments: string;
    editor_comments: string | null;
    conflict_declared: boolean;
    conflict_detail: string | null;
    submitted_at: string;
  };
}

export type ReportSource = Omit<NonNullable<ReviewerAssignmentView['report']>, 'submitted_at'> & { submitted_at: Date };

export interface ReviewerViewSource {
  assignment: {
    public_id: string;
    status: ReviewStatus;
    round_number: number;
    invited_at: Date;
    response_due: Date;
    review_due: Date;
    responded_at: Date | null;
    completed_at: Date | null;
  };
  submission: { title: string; abstract: string; keywords: string[]; article_type: ArticleType };
  sectionTitle: string;
  files: {
    public_id: string;
    kind: FileKind;
    original_name: string;
    size_bytes: string | number;
    round_number: number | null;
    metadata_scrubbed_at: Date | null;
  }[];
  report: ReportSource | null;
  attachment?: { original_name: string; size_bytes: string | number } | null;
}

export function neutralFileName(kind: FileKind, roundNumber: number, index: number, originalName: string): string {
  const extension = originalName.includes('.') ? originalName.split('.').pop()!.toLowerCase() : 'bin';
  const base = kind.replace(/_anonymised$/, '').replace(/_/g, '-');
  return `${base}-round-${roundNumber}${index > 0 ? `-${index + 1}` : ''}.${extension}`;
}

// Files a reviewer may see, with neutral names, in a stable order.
export function releasableFiles(
  files: ReviewerViewSource['files'],
  assignmentRound: number,
): (ReviewerViewSource['files'][number] & { name: string; round_number: number })[] {
  const counters = new Map<string, number>();
  return files
    .filter(
      (f) =>
        REVIEWER_FILE_KINDS.includes(f.kind) &&
        f.metadata_scrubbed_at !== null &&
        f.round_number !== null &&
        f.round_number <= assignmentRound,
    )
    .map((f) => {
      const key = `${f.kind}:${f.round_number}`;
      const index = counters.get(key) ?? 0;
      counters.set(key, index + 1);
      return { ...f, round_number: f.round_number!, name: neutralFileName(f.kind, f.round_number!, index, f.original_name) };
    });
}

export function toReviewerView(src: ReviewerViewSource): ReviewerAssignmentView {
  const a = src.assignment;
  const canDownload = REVIEWER_CAN_DOWNLOAD.includes(a.status);
  return {
    id: a.public_id,
    status: a.status,
    round_number: a.round_number,
    invited_at: a.invited_at.toISOString(),
    response_due: a.response_due.toISOString(),
    review_due: a.review_due.toISOString(),
    responded_at: a.responded_at?.toISOString() ?? null,
    completed_at: a.completed_at?.toISOString() ?? null,
    manuscript: {
      title: src.submission.title,
      abstract: src.submission.abstract,
      keywords: src.submission.keywords,
      section: src.sectionTitle,
      article_type: src.submission.article_type,
    },
    files: canDownload
      ? releasableFiles(src.files, a.round_number).map((f) => ({
          id: f.public_id,
          kind: f.kind,
          name: f.name,
          size_bytes: Number(f.size_bytes),
          round_number: f.round_number,
        }))
      : [],
    attachment: src.attachment
      ? { name: neutralFileName('review_attachment', a.round_number, 0, src.attachment.original_name), size_bytes: Number(src.attachment.size_bytes) }
      : null,
    report: src.report
      ? {
          originality: src.report.originality,
          design_soundness: src.report.design_soundness,
          statistics: src.report.statistics,
          conclusions: src.report.conclusions,
          clarity: src.report.clarity,
          recommendation: src.report.recommendation,
          author_comments: src.report.author_comments,
          editor_comments: src.report.editor_comments,
          conflict_declared: src.report.conflict_declared,
          conflict_detail: src.report.conflict_detail,
          submitted_at: src.report.submitted_at.toISOString(),
        }
      : null,
  };
}
