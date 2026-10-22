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

export const REFERENCE_PATTERN = /^AGR-\d{4}-\d{4,}$/;

export function formatReference(year: number, sequence: number): string {
  return `AGR-${year}-${String(sequence).padStart(4, '0')}`;
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

// ---------------------------------------------------------------- step 1

export const submissionTypeSchema = z.object({
  section_id: z.number().int().positive(),
  article_type: articleTypeSchema,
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
  revision: {
    label: 'Revised manuscript, anonymised (.docx)',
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
};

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

// From the author guidelines (REQUIREMENTS.md §4, §5.7).
export const SUBMISSION_CHECKLIST = {
  anonymised: 'The main manuscript contains no author names, affiliations or acknowledgements.',
  title_page: 'Author names, affiliations and acknowledgements are in the separate title page only.',
  line_numbers: 'The manuscript has continuous line numbers.',
  self_citation: 'Our own earlier work is cited in the third person ("previous work [12]"), not as "our previous work".',
  metadata_removed: 'Identifying document properties have been removed from the files.',
  all_authors_agree: 'Every author listed has seen and approved this submission.',
  not_elsewhere: 'The manuscript is not published or under consideration elsewhere.',
  sequence_data: 'Any sequence data is deposited (NCBI, ENA or DDBJ) or will be before acceptance.',
} as const;

export type ChecklistKey = keyof typeof SUBMISSION_CHECKLIST;

export const submitSchema = z.object({
  checklist: z.object(
    Object.fromEntries(
      Object.keys(SUBMISSION_CHECKLIST).map((key) => [
        key,
        z.literal(true, { message: 'Every checklist item must be confirmed' }),
      ]),
    ) as Record<ChecklistKey, z.ZodLiteral<true>>,
  ),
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
