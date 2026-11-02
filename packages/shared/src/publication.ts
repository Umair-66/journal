import { z } from 'zod';
import type { ArticleType } from './domain';

export const ARTICLE_KINDS = ['article', 'correction', 'retraction', 'expression_of_concern'] as const;
export type ArticleKind = (typeof ARTICLE_KINDS)[number];

export const NOTICE_KINDS = ['correction', 'retraction', 'expression_of_concern'] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

export const NOTICE_LABELS: Record<NoticeKind, string> = {
  correction: 'Correction',
  retraction: 'Retraction',
  expression_of_concern: 'Expression of concern',
};

// 10.PREFIX/{journal}.v{volume}i{issue}.{n} — DELIVERY_PLAN Phase 3, where
// {journal} is the journal's slug (jbi for JBI). The prefix is the journal's
// doi_prefix setting, else DOI_PREFIX, and stays 10.XXXXX until Crossref (preflight-allow: comment)
// assigns one.
export function articleDoi(prefix: string, journalSlug: string, volume: number, issue: number, n: number): string {
  return `${issueDoi(prefix, journalSlug, volume, issue)}.${n}`;
}

export function issueDoi(prefix: string, journalSlug: string, volume: number, issue: number): string {
  return `${prefix}/${journalSlug}.v${volume}i${issue}`;
}

// A notice's DOI extends the original's: .c1, .c2 for corrections, .r for the
// retraction, .e1 for expressions of concern. A notice is published at once
// and need not belong to an issue, so it cannot use the issue pattern.
export function noticeDoi(originalDoi: string, kind: NoticeKind, n: number): string {
  if (kind === 'retraction') return `${originalDoi}.r`;
  return `${originalDoi}.${kind === 'correction' ? 'c' : 'e'}${n}`;
}

export function doiSuffix(doi: string): string {
  return doi.slice(doi.indexOf('/') + 1);
}

// The public article URL key: the DOI suffix, e.g. "jbi.v1i2.3".
export function articleSlug(doi: string): string {
  return doiSuffix(doi).toLowerCase();
}

// The access model (R4, journal setting publishing_model). Undecided: tbc.
export const PUBLISHING_MODELS = ['open_access', 'subscription', 'hybrid', 'tbc'] as const;
export type PublishingModel = (typeof PUBLISHING_MODELS)[number];
export const PUBLISHING_MODEL_LABELS: Record<PublishingModel, string> = {
  open_access: 'Open access',
  subscription: 'Subscription',
  hybrid: 'Subscription, with an open-access option',
  tbc: 'To be confirmed',
};
// Anything else reads as tbc: an unknown value never claims open access.
export function publishingModel(value: unknown): PublishingModel {
  return (PUBLISHING_MODELS as readonly unknown[]).includes(value) ? (value as PublishingModel) : 'tbc';
}

// DOAJ lists fully open-access journals only. Under a subscription or hybrid
// model the DOAJ export is switched off (DELIVERY_PLAN 1R.4); while the model
// is open access or still to be confirmed, it stays available.
export function doajApplies(model: PublishingModel): boolean {
  return model === 'open_access' || model === 'tbc';
}

// Author charges (R6, journal setting fees_status). Undecided: tbc.
export const FEES_STATUSES = ['none', 'apc', 'tbc'] as const;
export type FeesStatus = (typeof FEES_STATUSES)[number];
export const FEES_STATUS_LABELS: Record<FeesStatus, string> = {
  none: 'No charges',
  apc: 'An article processing charge applies',
  tbc: 'To be confirmed',
};
export function feesStatus(value: unknown): FeesStatus {
  return (FEES_STATUSES as readonly unknown[]).includes(value) ? (value as FeesStatus) : 'tbc';
}

export interface SiteInfo {
  // The journal this site belongs to (Phase 9).
  journal: { slug: string; name: string; short_code: string };
  issn_online: string;
  issn_print: string;
  publisher_name: string;
  publisher_street: string;
  publisher_city: string;
  publisher_country: string;
  contact_email: string;
  funding_source: string;
  policies: { slug: string; title: string }[];
  // subtopics: the subject area's sub-topics (R2), in order.
  sections: { id: number; slug: string; title: string; scope: string; subtopics?: string[] }[];
  // Site switches (Phase 1R). Absent means the default: open, fees page
  // shown, no notice.
  submissions_open?: boolean;
  show_fees_page?: boolean;
  site_notice?: string;
  publication_frequency?: string;
  publishing_model?: PublishingModel;
  fees_status?: FeesStatus;
}

// The public editorial board (Phase 1R): board_members that are shown, in
// order. Not tied to user accounts; never an email address.
export interface PublicBoardMember {
  role_group: string;
  name: string;
  degrees: string | null;
  affiliation: string;
  country: string;
  orcid: string | null;
  expertise: string;
  bio: string;
  profile_url: string;
  photo_url: string | null;
}

export interface PublicAnnouncement {
  id: string;
  title: string;
  body_markdown: string;
  published_on: string;
}

// The fees page's slug: hidden with the show_fees_page switch.
export const FEES_PAGE_SLUG = 'fees';

export interface PublicAuthor {
  given_name: string;
  family_name: string;
  affiliation: string;
  orcid: string;
  is_corresponding: boolean;
}

export interface PublicArticleSummary {
  slug: string;
  kind: ArticleKind;
  title: string;
  authors: { given_name: string; family_name: string }[];
  doi: string | null;
  published_at: string;
  section: string | null;
  article_type: ArticleType | null;
  volume: number | null;
  issue: number | null;
  first_page: number | null;
  last_page: number | null;
  retracted: boolean;
}

export interface PublicArticle extends PublicArticleSummary {
  abstract: string | null;
  notice_text: string | null;
  keywords: string[];
  authors: PublicAuthor[];
  licence: string;
  year: number | null;
  received_at: string | null;
  accepted_at: string | null;
  galley_url: string | null;
  declarations: {
    conflict_statement: string | null;
    funding_statement: string | null;
    data_statement: string | null;
    ethics_approval: string | null;
    biosafety_approval: string | null;
    ai_disclosure: string | null;
  } | null;
  retracted_at: string | null;
  concern_at: string | null;
  // Notices about this article, and — for a notice — the article it concerns.
  notices: { slug: string; kind: ArticleKind; title: string; doi: string | null; published_at: string }[];
  concerns: { slug: string; title: string; doi: string | null } | null;
}

export interface PublicIssue {
  volume: number;
  number: number;
  year: number;
  title: string | null;
  published_at: string;
  doi: string | null;
  articles: PublicArticleSummary[];
}

export interface PublicIssueSummary {
  volume: number;
  number: number;
  year: number;
  title: string | null;
  published_at: string;
  article_count: number;
}

export interface BoardMember {
  given_name: string;
  family_name: string;
  degrees: string | null;
  affiliation: string | null;
  country: string | null;
  orcid: string | null;
  role: 'editor_in_chief' | 'journal_manager' | 'section_editor';
  section: string | null;
}

// ------------------------------------------------------------ production

export const PRODUCTION_STAGES = ['copyediting', 'proofreading'] as const;
export type ProductionStage = (typeof PRODUCTION_STAGES)[number];

export const productionResponseSchema = z
  .object({
    approve: z.boolean(),
    comment: z.string().trim().max(20_000).optional(),
  })
  .refine((v) => v.approve || (v.comment ?? '').length >= 5, {
    path: ['comment'],
    message: 'Say what needs to change',
  });

export const productionUploadNoteSchema = z.object({
  note: z.string().trim().max(5000).optional(),
});

// The publish gate's checks, by name. A failed gate reports which.
export const PUBLISH_CHECKS = [
  'reports',
  'accept_decision',
  'doi',
  'declarations',
  'galley',
  'galley_reachable',
  'publication_not_blocked',
  'scholar_tags',
  'crossref_confirmed',
  'preservation_receipt',
  // Phase 1R: a manually entered article's peer-review record, in place of
  // reports and accept_decision.
  'manual_entry_record',
] as const;
export type PublishCheck = (typeof PUBLISH_CHECKS)[number];
