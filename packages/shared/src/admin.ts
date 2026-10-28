import { z } from 'zod';
import { countryCodeSchema } from './auth';
import { decisionKindSchema, roleNameSchema, uuidSchema } from './domain';
import { orcidSchema } from './orcid';
import { NOTICE_KINDS } from './publication';

// Every admin action carries a justification, recorded in its audit event
// (DELIVERY_PLAN Phase 2).
export const justification = z
  .string()
  .trim()
  .min(10, 'Give a justification of at least 10 characters — it is recorded in the audit log')
  .max(2000);

export const justified = z.object({ justification });

// ------------------------------------------------------------- users

export const adminUserSearchSchema = z.object({
  q: z.string().trim().max(200).optional(),
  role: roleNameSchema.optional(),
  status: z.enum(['active', 'suspended', 'merged']).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

export const adminCreateUserSchema = z.object({
  email: z.email().trim().toLowerCase(),
  given_name: z.string().trim().min(1).max(200),
  family_name: z.string().trim().min(1).max(200),
  affiliation: z.string().trim().min(1).max(500),
  country: countryCodeSchema,
  orcid: orcidSchema,
  roles: z
    .array(z.object({ role: roleNameSchema, section_id: z.number().int().positive().nullable().default(null) }))
    .default([]),
  reviewing_interests: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
  justification,
});

export const adminRoleSchema = z.object({
  role: roleNameSchema,
  section_id: z.number().int().positive().nullable().default(null),
  justification,
});

export const adminProfileSchema = z.object({
  given_name: z.string().trim().min(1).max(200).optional(),
  family_name: z.string().trim().min(1).max(200).optional(),
  affiliation: z.string().trim().min(1).max(500).optional(),
  country: countryCodeSchema.optional(),
  degrees: z.string().trim().max(200).nullable().optional(),
  reviewing_interests: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  // Listed on the public editorial board. Only with written consent on file.
  board_listed: z.boolean().optional(),
  justification,
});

export const adminMergeSchema = z.object({ into_user_id: uuidSchema, justification });

// ------------------------------------------------------- submissions

export const adminSubmissionSearchSchema = z.object({
  q: z.string().trim().max(200).optional(),
  stage: z.string().trim().max(40).optional(),
  section_id: z.coerce.number().int().positive().optional(),
  flag: z.enum(['frozen', 'blocked', 'misconduct']).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

export const adminReassignSchema = z
  .object({
    section_id: z.number().int().positive().optional(),
    handling_editor_id: uuidSchema.nullable().optional(),
    justification,
  })
  .refine((v) => v.section_id !== undefined || v.handling_editor_id !== undefined, {
    message: 'Choose a new section or a handling editor',
  });

export const adminOverrideDecisionSchema = z.object({
  decision: decisionKindSchema,
  letter_to_author: z.string().trim().min(20).max(20_000),
  justification,
});

// ----------------------------------------------------------- articles

export const noticeSchema = z.object({
  kind: z.enum(NOTICE_KINDS),
  notice_text: z.string().trim().min(20, 'Write the notice').max(20_000),
  justification,
});

// Re-trigger a deposit for a published article (Crossref or preservation).
export const redepositSchema = z.object({
  target: z.enum(['crossref', 'preservation']),
  justification,
});

// ------------------------------------------------------------- issues

export const issueCreateSchema = z.object({
  volume: z.number().int().positive(),
  number: z.number().int().positive(),
  year: z.number().int().min(2020).max(2100),
  title: z.string().trim().max(300).nullable().default(null),
  scheduled_for: z.iso.date(),
  justification,
});

export const issueUpdateSchema = z.object({
  title: z.string().trim().max(300).nullable().optional(),
  scheduled_for: z.iso.date().optional(),
  status: z.enum(['future', 'in_preparation']).optional(),
  justification,
});

export const issueAssignSchema = z.object({ article_id: uuidSchema, justification });

export const issueOrderSchema = z.object({
  articles: z
    .array(
      z.object({
        article_id: uuidSchema,
        first_page: z.number().int().positive().nullable().default(null),
        last_page: z.number().int().positive().nullable().default(null),
      }),
    )
    .min(1),
  justification,
});

export const issuePublishSchema = z.object({
  justification,
  // Publishing with fewer research articles than the minimum (HEC: five)
  // needs its own, separately audited, justification.
  override: z.object({ justification }).optional(),
});

// ----------------------------------------------------- configuration

export const sectionConfigSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9-]+$/).max(80).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  abbreviation: z.string().trim().min(1).max(10).optional(),
  scope: z.string().trim().min(1).max(5000).optional(),
  accepts_submissions: z.boolean().optional(),
  sort_order: z.number().int().optional(),
  justification,
});

export const articleTypeConfigSchema = z.object({
  label: z.string().trim().min(1).max(100).optional(),
  min_words: z.number().int().positive().nullable().optional(),
  max_words: z.number().int().positive().nullable().optional(),
  abstract_words: z.number().int().positive().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  justification,
});

export const reviewFormFieldSchema = z.object({
  label: z.string().trim().min(1).max(200).optional(),
  help_text: z.string().trim().max(2000).optional(),
  justification,
});

export const settingValueSchema = z.object({ value: z.union([z.string(), z.number()]), justification });

export const templateConfigSchema = z.object({
  subject: z.string().max(500),
  body: z.string().trim().min(1).max(50_000),
  justification,
});

export const pageConfigSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body_markdown: z.string().trim().min(1).max(100_000),
  kind: z.enum(['policy', 'page']).optional(),
  sort_order: z.number().int().optional(),
  justification,
});

export const pageCreateSchema = pageConfigSchema.extend({
  slug: z.string().trim().regex(/^[a-z0-9-]+$/).max(80),
  kind: z.enum(['policy', 'page']),
});

// ------------------------------------------------------------ audit

export const auditQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  action: z.string().trim().max(100).optional(),
  actor_id: uuidSchema.optional(),
  subject_type: z.string().trim().max(50).optional(),
  subject_id: z.string().trim().max(100).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
});

// Settings an admin may edit, with their kind and, for [REQUIRED] values,
// the limit they may not be relaxed past.
export const EDITABLE_SETTINGS: Record<
  string,
  { kind: 'text' | 'issn' | 'number'; label: string; min?: number; max?: number }
> = {
  issn_online: { kind: 'issn', label: 'ISSN (online)' },
  issn_print: { kind: 'issn', label: 'ISSN (print)' },
  publisher_name: { kind: 'text', label: 'Publisher name' },
  publisher_street: { kind: 'text', label: 'Publisher street address' },
  publisher_city: { kind: 'text', label: 'Publisher city' },
  publisher_country: { kind: 'text', label: 'Publisher country' },
  contact_email: { kind: 'text', label: 'Contact email' },
  funding_source: { kind: 'text', label: 'Funding source for operating costs' },
  similarity_total_max: { kind: 'number', label: 'Similarity: total must be below (%)', min: 1, max: 100 },
  similarity_source_max: { kind: 'number', label: 'Similarity: single source at most (%)', min: 1, max: 100 },
  // REQUIREMENTS.md §2.2 [REQUIRED]: at least two reviewers.
  required_reports: { kind: 'number', label: 'Reports required before a decision', min: 2, max: 5 },
  invitation_response_days: { kind: 'number', label: 'Days to respond to an invitation', min: 1, max: 60 },
  review_period_days: { kind: 'number', label: 'Days to complete a review', min: 7, max: 120 },
  // §5.3 [REQUIRED]: in-house at most 10% a year.
  in_house_cap_percent: { kind: 'number', label: 'In-house cap (% of the year’s accepted articles)', min: 0, max: 10 },
  // §5.3 [REQUIRED]: at least five research articles per issue.
  issue_min_research_articles: { kind: 'number', label: 'Minimum research articles per issue', min: 5, max: 50 },
  // Phase 4: DOAJ-absence alerts start once the journal is in DOAJ.
  doaj_accepted: { kind: 'number', label: 'Accepted into DOAJ (1 = yes, 0 = not yet)', min: 0, max: 1 },
};

// Accepts the 0000-0000 placeholder; otherwise a real ISSN with a valid (preflight-allow: describes the detector)
// ISSN check character.
export function issnValid(value: string): boolean {
  if (!/^\d{4}-\d{3}[\dX]$/.test(value)) return false;
  if (value === '0000-0000') return true; // preflight-allow: the placeholder is valid input until assigned
  const digits = value.replace('-', '');
  const sum = [...digits.slice(0, 7)].reduce((acc, d, i) => acc + Number(d) * (8 - i), 0);
  const check = (11 - (sum % 11)) % 11;
  return digits[7] === (check === 10 ? 'X' : String(check));
}
