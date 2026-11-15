import { z } from 'zod';

// Phase 9 — the multi-journal platform: journals, their domains, plans and
// billing. Mirrors packages/db/migrations/018_multi_journal.sql.

export const JOURNAL_STATUSES = ['trial', 'active', 'suspended', 'cancelled'] as const;
export const journalStatusSchema = z.enum(JOURNAL_STATUSES);
export type JournalStatus = z.infer<typeof journalStatusSchema>;

export const SUSPENDED_REASONS = ['non_payment', 'trial_expired', 'manual'] as const;
export type SuspendedReason = (typeof SUSPENDED_REASONS)[number];

export const BILLING_INTERVALS = ['monthly', 'yearly'] as const;
export const billingIntervalSchema = z.enum(BILLING_INTERVALS);
export type BillingInterval = z.infer<typeof billingIntervalSchema>;

// A new journal's trial, and the grace after a failed payment before the
// journal is suspended.
export const TRIAL_DAYS = 30;
export const GRACE_DAYS = 7;

// Slugs that would collide with the platform's own subdomains or routes.
export const RESERVED_SLUGS = ['www', 'api', 'files', 'platform', 'start', 'admin', 'mail', 'static', 'status'] as const;

export const journalSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9-]{1,40}$/, 'Lower-case letters, digits and hyphens, starting with a letter (2–41 characters)')
  .refine((s) => !s.endsWith('-') && !s.includes('--'), 'No trailing or doubled hyphens')
  .refine((s) => !(RESERVED_SLUGS as readonly string[]).includes(s), 'That name is reserved');

export const shortCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9]{1,9}$/, 'Two to ten capital letters or digits, starting with a letter');

// A bare host name: no scheme, port or path. Stored lower case.
export const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, 'A domain name such as journal.example.org');

export const planCodeSchema = z.string().regex(/^[a-z][a-z0-9-]{1,30}$/);

const personName = z.string().trim().min(1).max(100);

export const createJournalSchema = z.object({
  name: z.string().trim().min(3).max(200),
  slug: journalSlugSchema,
  short_code: shortCodeSchema,
  plan: planCodeSchema,
  owner_email: z.email().trim().toLowerCase(),
  owner_given_name: personName,
  owner_family_name: personName,
});
export type CreateJournalInput = z.infer<typeof createJournalSchema>;

export const updateJournalSchema = z
  .object({
    name: z.string().trim().min(3).max(200),
    short_code: shortCodeSchema,
    plan: planCodeSchema,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');

// Suspend, reactivate and cancel, each with a reason for the audit trail.
export const journalActionSchema = z.object({
  reason: z.string().trim().min(5).max(2000),
});

// Manual billing mode only: the platform admin sets the status by hand.
export const setJournalStatusSchema = z.object({
  status: journalStatusSchema,
  reason: z.string().trim().min(5).max(2000),
});

export const domainInputSchema = z.object({ domain: domainSchema });

export const checkoutSchema = z.object({
  plan: planCodeSchema,
  interval: billingIntervalSchema.default('monthly'),
});

// The public /start form: a journal owner signs up on their own.
export const startJournalSchema = z.object({
  name: z.string().trim().min(3).max(200),
  slug: journalSlugSchema,
  short_code: shortCodeSchema.optional(),
  email: z.email().trim().toLowerCase(),
  given_name: personName,
  family_name: personName,
  plan: planCodeSchema,
});
export type StartJournalInput = z.infer<typeof startJournalSchema>;

// A short code from a journal name: the initials of its significant words,
// e.g. "Journal of Plant Pathology" → "JPP".
export function suggestShortCode(name: string): string {
  const skip = new Set(['of', 'and', 'the', 'for', 'in', 'on', 'a', 'an', '&']);
  const initials = name
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w.length > 0 && !skip.has(w.toLowerCase()))
    .map((w) => w[0]!.toUpperCase())
    .join('');
  const code = /^[A-Z]/.test(initials) ? initials.slice(0, 10) : `J${initials}`.slice(0, 10);
  return code.length >= 2 ? code : `${code}J`.slice(0, 10);
}

export interface PlanView {
  code: string;
  name: string;
  monthly_price: number;
  yearly_price: number;
  max_articles_per_year: number | null;
  max_users: number | null;
  checkout_monthly: boolean;
  checkout_yearly: boolean;
}

export interface PlatformJournal {
  id: string;
  slug: string;
  name: string;
  short_code: string;
  primary_domain: string;
  extra_domains: string[];
  status: JournalStatus;
  plan: string | null;
  owner: { id: string; email: string; name: string } | null;
  created_at: string;
  trial_ends_at: string | null;
  suspended_reason: SuspendedReason | null;
  suspended_at: string | null;
  cancelled_at: string | null;
  billing_interval: BillingInterval | null;
  subscribed: boolean;
  payment_failed_at: string | null;
}

export interface InvoiceView {
  id: string;
  amount_cents: number;
  currency: string;
  status: 'paid' | 'open' | 'failed' | 'void';
  period_start: string | null;
  period_end: string | null;
  hosted_invoice_url: string | null;
  paid_at: string | null;
  created_at: string;
}

// A DNS record a journal's owner must create for one of its domains:
// routing (A or CNAME to the web app) or verification (a TXT record the
// hosting provider asks for, proving the domain is the journal's).
export interface DnsRecord {
  type: 'A' | 'AAAA' | 'CNAME' | 'TXT';
  name: string;
  value: string;
  purpose: 'routing' | 'verification';
}

export interface DomainView {
  domain: string;
  primary: boolean;
  check: {
    checked_at: string;
    ok: boolean;
    resolved: string[];
    expected: string[];
    provider: 'caddy' | 'vercel';
    // Why the domain is not ready yet, or null.
    message: string | null;
  } | null;
  // The records to create: from the last check, else the provider's defaults.
  dns: DnsRecord[];
}

export interface PlatformDashboard {
  by_status: Record<JournalStatus, number>;
  // Monthly recurring revenue, cents: active subscriptions, yearly ones at a twelfth.
  mrr_cents: number;
  trials_ending_this_week: { slug: string; name: string; trial_ends_at: string }[];
  suspended_for_non_payment: { slug: string; name: string; suspended_at: string }[];
  billing_mode: 'stripe' | 'manual';
}

// The journal's own setup checklist, shown in its /admin until done.
export interface SetupChecklist {
  items: { key: 'issn' | 'board' | 'policies' | 'domain' | 'sections'; label: string; done: boolean; href: string }[];
}
