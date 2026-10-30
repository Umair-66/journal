import { z } from 'zod';
import { countryCodeSchema } from './auth';
import { decisionKindSchema, recommendationSchema, roleNameSchema, uuidSchema } from './domain';
import { orcidSchema } from './orcid';

// REQUIREMENTS.md §5.7, approved (tracking 0.1): total index below 19%, no
// single source above 5%. Changing either needs Dr Chachar's instruction.
export const SIMILARITY_THRESHOLDS = { total: 19, maxSource: 5 } as const;

export interface SimilarityThresholds {
  total: number;
  maxSource: number;
}

// Thresholds are editable in the admin portal (journal_settings); the
// approved values are the default.
export function similarityWithinThreshold(
  total: number,
  maxSource: number,
  thresholds: SimilarityThresholds = SIMILARITY_THRESHOLDS,
): boolean {
  return total < thresholds.total && maxSource <= thresholds.maxSource;
}

// Days, REQUIREMENTS.md §2.2 and DELIVERY_PLAN 1c.
export const INVITATION_RESPONSE_DAYS = 7;
export const REVIEW_PERIOD_DAYS = 21;

const percent = z.number().min(0).max(100);

// Manual entry in Phase 1: two numbers from the similarity report.
export const similaritySchema = z
  .object({ total: percent, max_source: percent })
  .refine((v) => v.max_source <= v.total, {
    path: ['max_source'],
    message: 'A single source cannot exceed the total',
  });

const letter = z.string().trim().min(20, 'Write the letter to the author').max(20_000);

export const deskRejectSchema = z.object({ letter_to_author: letter });

export const assignReviewerSchema = z.object({ reviewer_id: uuidSchema });

export const clearFileSchema = z.object({
  note: z.string().trim().min(5, 'Say what you checked').max(1000),
});

export const respondToInvitationSchema = z
  .object({
    accept: z.boolean(),
    decline_reason: z.string().trim().max(2000).optional(),
  })
  .refine((v) => v.accept || (v.decline_reason ?? '').length > 0, {
    path: ['decline_reason'],
    message: 'Please give a reason (a conflict of interest, lack of time, outside your expertise…)',
  });

// The review form (DELIVERY_PLAN Phase 0 sign-off): five 1–5 scores,
// comments for the author, comments for the editor only, a recommendation and
// a conflict-of-interest declaration — exactly the columns of review_reports.
const score = z.number().int().min(1).max(5);

export const REVIEW_SCORES = {
  originality: 'Originality',
  design_soundness: 'Soundness of design',
  statistics: 'Statistics',
  conclusions: 'Conclusions supported by the data',
  clarity: 'Clarity of presentation',
} as const;

export const reviewReportSchema = z
  .object({
    originality: score,
    design_soundness: score,
    statistics: score,
    conclusions: score,
    clarity: score,
    recommendation: recommendationSchema,
    author_comments: z.string().trim().min(20, 'Comments for the author are required').max(50_000),
    editor_comments: z.string().trim().max(50_000).optional(),
    conflict_declared: z.boolean(),
    conflict_detail: z.string().trim().max(5000).optional(),
  })
  .refine((v) => !v.conflict_declared || (v.conflict_detail ?? '').length > 0, {
    path: ['conflict_detail'],
    message: 'Describe the conflict',
  });
export type ReviewReportInput = z.input<typeof reviewReportSchema>;

export const POST_REVIEW_DECISIONS = ['accept', 'minor_revision', 'major_revision', 'reject'] as const;

export const decisionSchema = z.object({
  decision: decisionKindSchema.extract(POST_REVIEW_DECISIONS),
  letter_to_author: letter,
  internal_note: z.string().trim().max(20_000).optional(),
});

export const closeAssignmentSchema = z.object({
  reason: z.string().trim().max(2000).optional(),
});

// ---------------------------------------------------------- Phase 1R

export const handlingEditorSchema = z.object({ editor_id: uuidSchema });

// People search: registered users by role, name or expertise, with their
// current review load.
export const peopleSearchSchema = z.object({
  role: roleNameSchema.optional(),
  q: z.string().trim().max(200).optional(),
});

// Invite someone by email. An account is created if none exists (with the
// reviewer role and a set-password link); ORCID is required on every
// account (D-027).
export const inviteByEmailSchema = z.object({
  email: z.email().trim().toLowerCase().max(320),
  given_name: z.string().trim().min(1).max(200),
  family_name: z.string().trim().min(1).max(200),
  affiliation: z.string().trim().min(1).max(500),
  country: countryCodeSchema,
  orcid: orcidSchema,
});

export const noteSchema = z.object({ body: z.string().trim().min(1).max(20_000) });

export const reviewerSearchSchema = z.object({
  q: z.string().trim().max(200).optional(),
  country: z.string().trim().max(2).optional(),
  affiliation: z.string().trim().max(200).optional(),
});
