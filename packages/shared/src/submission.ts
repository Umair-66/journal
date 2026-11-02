import { z } from 'zod';
import {
  ABSTRACT_WORD_LIMITS,
  articleTypeSchema,
  type ArticleType,
  type FileKind,
  type SubmissionStage,
} from './domain';
import { countryCodeSchema } from './auth';
import { orcidSchema } from './orcid';

// CODE-YYYY-NNNN, where CODE is the journal's short code (JBI for JBI).
export const REFERENCE_PATTERN = /^[A-Z][A-Z0-9]{1,9}-\d{4}-\d{4,}$/;

export function formatReference(shortCode: string, year: number, sequence: number): string {
  return `${shortCode}-${year}-${String(sequence).padStart(4, '0')}`;
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

// ---------------------------------------------------------------- step 1

export const submissionTypeSchema = z.object({
  section_id: z.number().int().positive(),
  article_type: articleTypeSchema,
  // One of the section's sub-topics, when the section lists any (Phase 1R).
  subtopic: z.string().trim().min(1).max(300).nullable().default(null),
});

// ---------------------------------------------------------------- step 2

export const contributorSchema = z.object({
  given_name: z.string().trim().min(1).max(200),
  family_name: z.string().trim().min(1).max(200),
  email: z.email().trim().toLowerCase().max(320),
  affiliation: z.string().trim().min(1).max(500),
  country: countryCodeSchema.nullable().default(null),
  // Mandatory for every author (REQUIREMENTS.md §5.7).
  orcid: orcidSchema,
  is_corresponding: z.boolean().default(false),
});
export type ContributorInput = z.input<typeof contributorSchema>;

export const metadataSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    abstract: z.string().trim().min(1).max(10_000),
    keywords: z.array(z.string().trim().min(1).max(100)).min(3, 'Give at least 3 keywords').max(10),
    contributors: z.array(contributorSchema).min(1, 'Add at least one author').max(50),
  })
  .superRefine((value, ctx) => {
    if (!value.contributors.some((c) => c.is_corresponding)) {
      ctx.addIssue({ code: 'custom', path: ['contributors'], message: 'Mark one author as corresponding' });
    }
    const seen = new Set<string>();
    value.contributors.forEach((c, i) => {
      if (seen.has(c.orcid)) {
        ctx.addIssue({ code: 'custom', path: ['contributors', i, 'orcid'], message: 'ORCID iD listed twice' });
      }
      seen.add(c.orcid);
    });
  });
export type MetadataInput = z.input<typeof metadataSchema>;

// The abstract limit depends on the article type chosen in step 1.
export function abstractWithinLimit(abstract: string, type: ArticleType): boolean {
  return wordCount(abstract) <= ABSTRACT_WORD_LIMITS[type];
}

// ---------------------------------------------------------------- step 3

export interface FileRule {
  extensions: string[];
  // The stages in which an author may upload this kind.
  stages: SubmissionStage[];
  // At most one live file of this kind per round.
  single: boolean;
  label: string;
}

export const AUTHOR_FILE_RULES: Partial<Record<FileKind, FileRule>> = {
  manuscript_anonymised: {
    label: 'Anonymised manuscript (.docx)',
    extensions: ['docx'],
    stages: ['incomplete'],
    single: true,
  },
  title_page: {
    label: 'Title page with author details (.docx or .pdf)',
    extensions: ['docx', 'pdf'],
    stages: ['incomplete'],
    single: true,
  },
  figure: {
    label: 'Figure',
    extensions: ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'pdf'],
    stages: ['incomplete', 'revision_requested'],
    single: false,
  },
  supplementary: {
    label: 'Supplementary file',
    extensions: ['pdf', 'docx', 'xlsx', 'csv', 'txt', 'zip'],
    stages: ['incomplete', 'revision_requested'],
    single: false,
  },
  // The clean revised manuscript under its Phase 1 name; revised_clean is the
  // same file under its Phase 1R name, and an author uploads one or the other.
  revision: {
    label: 'Revised manuscript, anonymised (.docx)',
    extensions: ['docx'],
    stages: ['revision_requested'],
    single: true,
  },
  revised_clean: {
    label: 'Revised manuscript, clean, anonymised (.docx)',
    extensions: ['docx'],
    stages: ['revision_requested'],
    single: true,
  },
  revised_tracked: {
    label: 'Revised manuscript with tracked changes, anonymised (.docx)',
    extensions: ['docx'],
    stages: ['revision_requested'],
    single: true,
  },
  response_to_reviewers: {
    label: 'Response to reviewers, anonymised (.docx)',
    extensions: ['docx'],
    stages: ['revision_requested'],
    single: true,
  },
  // Optional, for the editor only; the cover letter text is a declaration.
  cover_letter: {
    label: 'Cover letter (.docx or .pdf)',
    extensions: ['docx', 'pdf'],
    stages: ['incomplete'],
    single: true,
  },
};

// Either name for the clean revised manuscript satisfies a resubmission.
export const CLEAN_REVISION_KINDS = ['revision', 'revised_clean'] as const satisfies readonly FileKind[];

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

// ---------------------------------------------------------------- step 4

const statement = z.string().trim().min(1, 'Required — write "None" or "Not applicable" if so').max(10_000);

// Every declaration is required (F2). The publish gate in Phase 3 refuses an
// article with any declaration null.
export const declarationsSchema = z.object({
  cover_letter: statement,
  conflict_statement: statement,
  funding_statement: statement,
  data_statement: statement,
  ethics_approval: statement,
  biosafety_approval: statement,
  ai_disclosure: statement,
});
export type DeclarationsInput = z.input<typeof declarationsSchema>;

export const DECLARATION_LABELS: Record<keyof DeclarationsInput, string> = {
  cover_letter: 'Cover letter to the editor',
  conflict_statement: 'Conflict of interest statement',
  funding_statement: 'Funding statement',
  data_statement: 'Data availability statement',
  ethics_approval: 'Ethics approval',
  biosafety_approval: 'Biosafety approval',
  ai_disclosure: 'Use of generative AI',
};

// ---------------------------------------------------------------- step 5

// How reviewers and authors are hidden from each other (journal setting
// review_model). Single-anonymised is the journal's model (R3); double-blind
// stays available, and is what an unreadable setting falls back to, since
// that never weakens anonymity.
export const REVIEW_MODELS = ['double_blind', 'single_anonymised'] as const;
export type ReviewModel = (typeof REVIEW_MODELS)[number];
export const DEFAULT_REVIEW_MODEL: ReviewModel = 'single_anonymised';
export const FALLBACK_REVIEW_MODEL: ReviewModel = 'double_blind';

// The nine items of Dr Chachar's prototype (its lib/constants.ts), then the
// four that only double-blind review needs, from our author guidelines
// (REQUIREMENTS.md §4, §5.7).
export const SUBMISSION_CHECKLIST = {
  scope: 'The manuscript fits the journal’s aims and scope.',
  approved: 'All authors have approved the submitted manuscript.',
  original: 'The work is original, appropriately attributed, and not under consideration elsewhere.',
  complete: 'Figures, tables, and references are complete.',
  ethics: 'Relevant ethics approval and consent information is included.',
  funding: 'Funding sources and competing interests are disclosed.',
  contributions: 'Author contributions and data availability are stated.',
  permissions: 'Required permissions and reporting checklists are supplied.',
  corresponding: 'Corresponding-author details are accurate.',
  anonymised: 'The main manuscript contains no author names, affiliations or acknowledgements.',
  title_page: 'Author names, affiliations and acknowledgements are in the separate title page only.',
  self_citation: 'Our own earlier work is cited in the third person ("previous work [12]"), not as "our previous work".',
  metadata_removed: 'Identifying document properties have been removed from the files.',
} as const;

export type ChecklistKey = keyof typeof SUBMISSION_CHECKLIST;

const DOUBLE_BLIND_ONLY: readonly ChecklistKey[] = ['anonymised', 'title_page', 'self_citation', 'metadata_removed'];

// The items an author must tick under the journal's review model.
export function checklistFor(model: ReviewModel): { key: ChecklistKey; text: string }[] {
  return (Object.entries(SUBMISSION_CHECKLIST) as [ChecklistKey, string][])
    .filter(([key]) => model === 'double_blind' || !DOUBLE_BLIND_ONLY.includes(key))
    .map(([key, text]) => ({ key, text }));
}

// Which items are required depends on the review model, a setting, so the api
// checks the ticks against checklistFor() rather than a fixed shape.
export const submitSchema = z.object({
  checklist: z.record(z.string().max(50), z.boolean()),
});

// ---------------------------------------------------------------- withdraw

export const withdrawSchema = z.object({
  reason: z.string().trim().min(10, 'Tell the editors why (at least 10 characters)').max(2000),
});

// ---------------------------------------------------------------- views

export interface SubmissionFileView {
  id: string; // public UUID
  kind: FileKind;
  original_name: string;
  size_bytes: number;
  sha256: string;
  uploaded_at: string;
  round_number: number | null;
  scrubbed: boolean;
}

export interface ContributorView {
  given_name: string;
  family_name: string;
  email: string;
  affiliation: string;
  country: string | null;
  orcid: string;
  is_corresponding: boolean;
}
