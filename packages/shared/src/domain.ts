import { z } from 'zod';

// Mirrors of the enums in packages/db/migrations/001_initial_schema.sql.
// A unit test in packages/db asserts the two stay in step.

export const ROLE_NAMES = [
  'site_admin',
  'journal_manager',
  'editor_in_chief',
  'section_editor',
  'reviewer',
  'author',
  'reader',
  'copyeditor',
  'layout_editor',
  'proofreader',
] as const;
export const roleNameSchema = z.enum(ROLE_NAMES);
export type RoleName = z.infer<typeof roleNameSchema>;

// Roles a person may give themselves at registration. Everything else is
// granted by a Journal Manager (F11).
export const SELF_REGISTRABLE_ROLES = ['author', 'reader'] as const satisfies readonly RoleName[];

// Roles that require TOTP MFA before any route guarded for them is reachable.
export const MFA_REQUIRED_ROLES = [
  'site_admin',
  'journal_manager',
  'editor_in_chief',
  'section_editor',
  'copyeditor',
  'layout_editor',
  'proofreader',
] as const satisfies readonly RoleName[];

// Roles that make a submission "in-house" (F17, HEC 10% cap).
export const IN_HOUSE_ROLES = [
  'journal_manager',
  'editor_in_chief',
  'section_editor',
] as const satisfies readonly RoleName[];

// Roles that may work the editorial workflow. A section editor is further
// limited to their own sections.
export const EDITORIAL_ROLES = [
  'journal_manager',
  'editor_in_chief',
  'section_editor',
] as const satisfies readonly RoleName[];

// Roles that may grant and revoke roles.
export const ROLE_ADMIN_ROLES = ['site_admin', 'journal_manager'] as const satisfies readonly RoleName[];

export const SUBMISSION_STAGES = [
  'incomplete',
  'submitted',
  // An editor has taken it as handling editor (Phase 1R).
  'with_editor',
  'screening',
  'desk_rejected',
  'under_review',
  'revision_requested',
  'accepted',
  'rejected',
  'withdrawn',
  'copyediting',
  'proofreading',
  'scheduled',
  'published',
] as const;
export const submissionStageSchema = z.enum(SUBMISSION_STAGES);
export type SubmissionStage = z.infer<typeof submissionStageSchema>;

export const ARTICLE_TYPES = [
  'research_article',
  'short_communication',
  'review',
  'methods_paper',
  'data_note',
] as const;
export const articleTypeSchema = z.enum(ARTICLE_TYPES);
export type ArticleType = z.infer<typeof articleTypeSchema>;

export const ARTICLE_TYPE_LABELS: Record<ArticleType, string> = {
  research_article: 'Research article',
  short_communication: 'Short communication',
  review: 'Review',
  methods_paper: 'Methods paper',
  data_note: 'Data note',
};

// REQUIREMENTS.md §2.4.
export const ABSTRACT_WORD_LIMITS: Record<ArticleType, number> = {
  research_article: 250,
  short_communication: 150,
  review: 250,
  methods_paper: 200,
  data_note: 150,
};

export const FILE_KINDS = [
  'manuscript_anonymised',
  'title_page',
  'figure',
  'supplementary',
  'revision',
  'response_to_reviewers',
  'copyedited',
  'proof',
  'galley_pdf',
  // Phase 1R.
  'cover_letter',
  'revised_tracked',
  'revised_clean',
  'review_attachment',
  'article_pdf',
] as const;
export const fileKindSchema = z.enum(FILE_KINDS);
export type FileKind = z.infer<typeof fileKindSchema>;

export const REVIEW_STATUSES = [
  'invited',
  'accepted',
  'declined',
  'in_progress',
  'submitted',
  'overdue',
  'cancelled',
  'unresponsive',
] as const;
export const reviewStatusSchema = z.enum(REVIEW_STATUSES);
export type ReviewStatus = z.infer<typeof reviewStatusSchema>;

export const RECOMMENDATIONS = ['accept', 'minor_revision', 'major_revision', 'reject'] as const;
export const recommendationSchema = z.enum(RECOMMENDATIONS);
export type Recommendation = z.infer<typeof recommendationSchema>;

export const DECISION_KINDS = [
  'desk_reject',
  'send_to_review',
  'accept',
  'minor_revision',
  'major_revision',
  'reject',
] as const;
export const decisionKindSchema = z.enum(DECISION_KINDS);
export type DecisionKind = z.infer<typeof decisionKindSchema>;

export const uuidSchema = z.uuid();
