import type {
  ArticleType,
  ContributorView,
  DecisionKind,
  Recommendation,
  ReviewStatus,
  SubmissionFileView,
  SubmissionStage,
} from '@agriome/shared';

// Mirrors EditorialService.view in apps/api. Editors only.
export interface EditorAssignment {
  id: string;
  round_number: number;
  status: ReviewStatus;
  invited_at: string;
  responded_at: string | null;
  response_due: string;
  review_due: string;
  completed_at: string | null;
  decline_reason: string | null;
  closed_reason: string | null;
  reminders_sent: number;
  escalated_at: string | null;
  reviewer_id: string;
  given_name: string;
  family_name: string;
  email: string;
  affiliation: string | null;
  originality: number | null;
  design_soundness: number | null;
  statistics: number | null;
  conclusions: number | null;
  clarity: number | null;
  recommendation: Recommendation | null;
  author_comments: string | null;
  editor_comments: string | null;
  conflict_declared: boolean | null;
  conflict_detail: string | null;
  report_submitted_at: string | null;
  attachment_id: string | null;
  attachment_cleared: boolean | null;
  attachment_forwarded_at: string | null;
}

export interface EditorSubmission {
  id: string;
  reference: string;
  stage: SubmissionStage;
  section: { id: number; title: string };
  article_type: ArticleType;
  subtopic: string | null;
  title: string;
  abstract: string;
  keywords: string[];
  current_round: number;
  submitted_at: string;
  is_in_house: boolean;
  handling_editor: { id: string; name: string } | null;
  withdrawn_at: string | null;
  withdrawal_reason: string | null;
  notes: { id: string; body: string; created_at: string; author: string }[];
  similarity: { total: number | null; max_source: number | null; checked_at: string | null };
  contributors: ContributorView[];
  declarations: Record<string, string | null>;
  files: (SubmissionFileView & { scrub_report: { residual_risks?: string[]; cleared_note?: string } | null })[];
  rounds: { round_number: number; opened_at: string; closed_at: string | null }[];
  assignments: EditorAssignment[];
  decisions: {
    round_number: number;
    decision: DecisionKind;
    letter_to_author: string;
    internal_note: string | null;
    decided_at: string;
    decided_by: string;
  }[];
  audit: { occurred_at: string; action: string; actor_role: string | null; actor: string; payload: Record<string, unknown> }[];
  templates: { desk_reject: string; decisions: Record<string, string> };
}

export interface ReviewerCandidate {
  id: string;
  given_name: string;
  family_name: string;
  email: string;
  affiliation: string | null;
  country: string | null;
  reviewing_interests: string[] | null;
  expertise: string | null;
  has_reviewer_role: boolean;
  active_load: number;
  completed_last_year: number;
  declined_last_year: number;
  in_this_round: boolean;
  conflicts: string[];
}

// GET /editorial/people
export interface Person {
  id: string;
  title: string | null;
  given_name: string;
  family_name: string;
  email: string;
  affiliation: string | null;
  country: string | null;
  expertise: string | null;
  reviewing_interests: string[];
  wants_review: boolean;
  roles: string[];
  active_load: number;
}
