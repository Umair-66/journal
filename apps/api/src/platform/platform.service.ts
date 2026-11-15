import { resolve4 } from 'node:dns/promises';
import {
  BadGatewayException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  JOURNAL_STATUSES,
  type ApiEnv,
  type DnsRecord,
  type DomainView,
  type JournalStatus,
  type PlatformDashboard,
  type PlatformJournal,
  type SetupChecklist,
  type SuspendedReason,
  type updateJournalSchema,
} from '@jbi/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import type { RequestMeta } from '../common/request';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';
import { JOURNAL_COLUMNS, JournalsService, type Journal } from '../tenancy/tenancy';
import { BillingService } from './billing.service';
import { DOMAIN_PROVIDER, DomainProviderError, type DnsResolver, type DomainProvider, type DomainState } from './domain-provider';

// role: who acted, for the audit trail — the platform admin, or a journal's
// own admin managing its domains.
// The jobs act as no one (userId and role null).
export type Actor = { userId: string | null; meta?: RequestMeta; role?: 'platform_admin' | 'journal_manager' | null };

// How a domain's A record is looked up. A provider so tests answer it.
export const DNS_RESOLVER = Symbol('DNS_RESOLVER');
export type { DnsResolver };
export const systemResolver: DnsResolver = (domain) => resolve4(domain);

// The platform owner's view of every journal (Phase 9): the journals, their
// domains and status, and the dashboard. Every action is audited against
// the journal it concerns.
@Injectable()
export class PlatformService {
  private readonly logger = new Logger(PlatformService.name);

  constructor(
    private readonly db: Database,
    private readonly journals: JournalsService,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
    @Inject(DOMAIN_PROVIDER) private readonly domainProvider: DomainProvider,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  // ---------------------------------------------------------- journals

  async list(status?: string): Promise<PlatformJournal[]> {
    const filter = (JOURNAL_STATUSES as readonly string[]).includes(status ?? '') ? status : null;
    const { rows } = await this.db.query<Journal & { owner_email: string | null; owner_name: string | null }>(
      `SELECT j.*, u.email AS owner_email, u.given_name || ' ' || u.family_name AS owner_name
         FROM journals j LEFT JOIN users u ON u.id = j.owner_user_id
        WHERE ($1::journal_status IS NULL OR j.status = $1::journal_status)
        ORDER BY j.created_at, j.slug`,
      [filter],
    );
    return rows.map((r) => this.view(r));
  }

  async get(slug: string): Promise<PlatformJournal & { invoices: Awaited<ReturnType<BillingService['invoices']>>; domains: DomainView[] }> {
    const j = await this.bySlug(slug);
    const owner = j.owner_user_id
      ? await this.db.one<{ owner_email: string; owner_name: string }>(
          `SELECT email AS owner_email, given_name || ' ' || family_name AS owner_name FROM users WHERE id = $1`,
          [j.owner_user_id],
        )
      : undefined;
    return { ...this.view({ ...j, owner_email: owner?.owner_email ?? null, owner_name: owner?.owner_name ?? null }), invoices: await this.billing.invoices(j.id), domains: await this.domains(j) };
  }

  private view(j: Journal & { owner_email: string | null; owner_name: string | null }): PlatformJournal {
    const iso = (d: Date | null) => d?.toISOString() ?? null;
    return {
      id: j.id,
      slug: j.slug,
      name: j.name,
      short_code: j.short_code,
      primary_domain: j.primary_domain,
      extra_domains: j.extra_domains,
      status: j.status,
      plan: j.plan,
      owner: j.owner_user_id ? { id: j.owner_user_id, email: j.owner_email ?? '', name: j.owner_name ?? '' } : null,
      created_at: j.created_at.toISOString(),
      trial_ends_at: iso(j.trial_ends_at),
      suspended_reason: j.suspended_reason,
      suspended_at: iso(j.suspended_at),
      cancelled_at: iso(j.cancelled_at),
      billing_interval: j.billing_interval,
      subscribed: j.stripe_subscription_id !== null,
      payment_failed_at: iso(j.payment_failed_at),
    };
  }

  async bySlug(slug: string, q: Queryable = this.db, lock = false): Promise<Journal> {
    const j = await this.db.one<Journal>(`SELECT ${JOURNAL_COLUMNS} FROM journals WHERE slug = $1${lock ? ' FOR NO KEY UPDATE' : ''}`, [slug], q);
    if (!j) throw new NotFoundException('No such journal');
    return j;
  }

  async update(slug: string, body: z.output<typeof updateJournalSchema>, actor: Actor): Promise<void> {
    await this.db.tx(async (q) => {
      const j = await this.bySlug(slug, q, true);
      if (body.plan && !(await this.db.one('SELECT 1 FROM plans WHERE code = $1 AND active', [body.plan], q))) {
        throw new UnprocessableEntityException('No such plan');
      }
      if (body.short_code && body.short_code !== j.short_code && (await this.db.one('SELECT 1 FROM journals WHERE short_code = $1', [body.short_code], q))) {
        throw new ConflictException('That short code is used by another journal');
      }
      await q.query(
        `UPDATE journals SET name = coalesce($2, name), short_code = coalesce($3, short_code), plan = coalesce($4, plan) WHERE id = $1`,
        [j.id, body.name ?? null, body.short_code ?? null, body.plan ?? null],
      );
      await this.record(j.id, actor, 'platform.journal_updated', { before: { name: j.name, short_code: j.short_code, plan: j.plan }, changes: body }, q);
    });
  }

  // Suspend, reactivate or cancel; or, in manual billing mode, any status.
  async changeStatus(slug: string, to: JournalStatus, reason: string, actor: Actor, opts: { manualOnly?: boolean; reactivate?: boolean } = {}): Promise<void> {
    if (opts.manualOnly && this.billing.mode() !== 'manual') {
      throw new ConflictException({ code: 'billing_stripe', message: 'Billing runs through Stripe: status follows the subscription. Suspend, reactivate or cancel instead.' });
    }
    await this.db.tx(async (q) => {
      const j = await this.bySlug(slug, q, true);
      if (j.status === to) throw new ConflictException(`The journal is already ${to}`);
      if (j.status === 'cancelled' && to !== 'active' && to !== 'trial') throw new ConflictException('A cancelled journal can only be reactivated');
      // Reactivating a journal whose trial has not run out, with no
      // subscription, returns it to its trial rather than making it paying.
      if (opts.reactivate && j.trial_ends_at && j.trial_ends_at > new Date() && !j.stripe_subscription_id) to = 'trial';
      const why: SuspendedReason | null = to === 'suspended' ? 'manual' : null;
      await this.billing.setStatus(j, to, why, actor, reason, q);
      if (to === 'trial' && !opts.reactivate) await q.query(`UPDATE journals SET trial_ends_at = greatest(coalesce(trial_ends_at, now()), now() + interval '30 days') WHERE id = $1`, [j.id]);
    });
  }

  // ----------------------------------------------------------- domains
  //
  // A journal's own domains are attached through DOMAIN_PROVIDER: Vercel's
  // project domains, or Caddy on this server (platform/domain-provider.ts).
  // Each check keeps the records the journal's owner must create and why the
  // domain is not ready; unverified domains are re-checked by the jobs.

  async domains(j: Journal): Promise<DomainView[]> {
    const { rows } = await this.db.query<{
      domain: string;
      checked_at: Date;
      ok: boolean;
      resolved: string[];
      expected: string[];
      provider: 'caddy' | 'vercel';
      records: DnsRecord[];
      message: string | null;
    }>(
      'SELECT domain, checked_at, ok, resolved, expected, provider, records, message FROM domain_checks WHERE journal_id = $1',
      [j.id],
    );
    const checks = new Map(rows.map((r) => [r.domain, r]));
    return [j.primary_domain, ...j.extra_domains].map((domain, i) => {
      const c = checks.get(domain);
      // Records from another provider's check (before a switch) no longer apply.
      const records = c && c.provider === this.domainProvider.kind && c.records.length > 0 ? c.records : this.domainProvider.instructions(domain);
      return {
        domain,
        primary: i === 0,
        check: c
          ? { checked_at: c.checked_at.toISOString(), ok: c.ok, resolved: c.resolved, expected: c.expected, provider: c.provider, message: c.message }
          : null,
        dns: records,
      };
    });
  }

  async addDomain(j: Journal, domain: string, actor: Actor): Promise<void> {
    if (domain === this.env.PLATFORM_DOMAIN || domain.endsWith(`.${this.env.PLATFORM_DOMAIN}`)) {
      throw new UnprocessableEntityException(`Addresses under ${this.env.PLATFORM_DOMAIN} are the platform's own`);
    }
    if (this.journals.isPlatformHost(domain)) throw new UnprocessableEntityException('That address is the platform’s own');
    await this.db.tx(async (q) => {
      const current = await this.db.one<{ primary_domain: string; extra_domains: string[] }>(
        'SELECT primary_domain, extra_domains FROM journals WHERE id = $1 FOR NO KEY UPDATE',
        [j.id],
        q,
      );
      if (current!.primary_domain === domain || current!.extra_domains.includes(domain)) throw new ConflictException('The journal already has that domain');
      if (current!.extra_domains.length >= 10) throw new UnprocessableEntityException('A journal has at most ten extra domains');
      try {
        await q.query('UPDATE journals SET extra_domains = array_append(extra_domains, $2) WHERE id = $1', [j.id, domain]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') throw new ConflictException('That domain belongs to another journal');
        throw error;
      }
      await this.record(j.id, actor, 'platform.domain_added', { domain, provider: this.domainProvider.kind }, q);
    });
    // Attached at the provider once the domain is the journal's. If the
    // provider refuses it, the journal does not keep it.
    let state: DomainState;
    try {
      state = await this.domainProvider.add(domain);
    } catch (error) {
      const reason = (error as Error).message;
      await this.db.tx(async (q) => {
        await q.query('UPDATE journals SET extra_domains = array_remove(extra_domains, $2) WHERE id = $1', [j.id, domain]);
        await this.record(j.id, actor, 'platform.domain_refused', { domain, provider: this.domainProvider.kind, reason }, q);
      });
      throw httpError(error);
    }
    // Vercel's answer carries the records to create (its TXT challenge);
    // Caddy's are the server addresses, shown without a check.
    if (this.domainProvider.kind === 'vercel') await this.saveCheck(j.id, domain, state);
  }

  async removeDomain(j: Journal, domain: string, actor: Actor): Promise<void> {
    await this.db.tx(async (q) => {
      const current = await this.db.one<{ primary_domain: string; extra_domains: string[] }>(
        'SELECT primary_domain, extra_domains FROM journals WHERE id = $1 FOR NO KEY UPDATE',
        [j.id],
        q,
      );
      if (current!.primary_domain === domain) throw new ConflictException('Make another domain primary before removing this one');
      if (!current!.extra_domains.includes(domain)) throw new NotFoundException('The journal has no such domain');
      await q.query('UPDATE journals SET extra_domains = array_remove(extra_domains, $2) WHERE id = $1', [j.id, domain]);
      await q.query('DELETE FROM domain_checks WHERE journal_id = $1 AND domain = $2', [j.id, domain]);
      await this.record(j.id, actor, 'platform.domain_removed', { domain }, q);
    });
    // The journal no longer answers there whatever the provider says (the
    // api refuses unknown hosts); a failed detach is recorded, not raised.
    try {
      await this.domainProvider.remove(domain);
    } catch (error) {
      this.logger.warn(`detaching ${domain} from ${this.domainProvider.kind} failed: ${(error as Error).message}`);
      await this.record(j.id, actor, 'platform.domain_detach_failed', { domain, provider: this.domainProvider.kind, reason: (error as Error).message });
    }
  }

  // Makes an extra domain the primary one (the one links and identifiers
  // use); the old primary becomes an extra domain. Only a verified domain.
  async makePrimary(j: Journal, domain: string, actor: Actor): Promise<void> {
    await this.db.tx(async (q) => {
      const current = await this.db.one<{ primary_domain: string; extra_domains: string[] }>(
        'SELECT primary_domain, extra_domains FROM journals WHERE id = $1 FOR NO KEY UPDATE',
        [j.id],
        q,
      );
      if (current!.primary_domain === domain) throw new ConflictException('That is already the primary domain');
      if (!current!.extra_domains.includes(domain)) throw new NotFoundException('The journal has no such domain');
      const check = await this.db.one<{ ok: boolean }>('SELECT ok FROM domain_checks WHERE journal_id = $1 AND domain = $2', [j.id, domain], q);
      if (!check?.ok) throw new UnprocessableEntityException('Verify the domain before making it primary');
      await q.query(
        `UPDATE journals SET primary_domain = $2, extra_domains = array_append(array_remove(extra_domains, $2), $3) WHERE id = $1`,
        [j.id, domain, current!.primary_domain],
      );
      await this.record(j.id, actor, 'platform.domain_made_primary', { domain, previous: current!.primary_domain }, q);
    });
  }

  // Asks the provider whether the domain is ready (for Vercel: asks it to
  // verify the TXT challenge, then reads its view of the domain's DNS). The
  // result is kept, good or bad.
  async verifyDomain(j: Journal, domain: string, actor: Actor): Promise<DomainView> {
    if (j.primary_domain !== domain && !j.extra_domains.includes(domain)) throw new NotFoundException('The journal has no such domain');
    let state: DomainState;
    try {
      state = await this.domainProvider.check(domain);
    } catch (error) {
      if (!(error instanceof DomainProviderError)) throw error;
      state = { ok: false, records: this.domainProvider.instructions(domain), message: error.message, resolved: [], expected: [] };
    }
    await this.db.tx(async (q) => {
      await this.saveCheck(j.id, domain, state, q);
      await this.record(
        j.id,
        actor,
        'platform.domain_checked',
        { domain, ok: state.ok, provider: this.domainProvider.kind, resolved: state.resolved, expected: state.expected },
        q,
      );
    });
    return (await this.domains(await this.journals.byId(j.id))).find((d) => d.domain === domain)!;
  }

  // The jobs' sweep (every ten minutes): each own domain of an open journal
  // that is not verified yet (last checked over five minutes ago), or was
  // last checked over a day ago, is checked again, a few at a time. The
  // platform's subdomains are the wildcard's and are left alone.
  async sweepDomains(now: Date = new Date(), limit = 50): Promise<number> {
    const { rows } = await this.db.query<{ journal_id: string; domain: string }>(
      `SELECT j.id AS journal_id, d.domain
         FROM journals j
        CROSS JOIN LATERAL unnest(array_prepend(j.primary_domain, j.extra_domains)) AS d(domain)
         LEFT JOIN domain_checks c ON c.journal_id = j.id AND c.domain = d.domain
        WHERE j.status IN ('trial', 'active')
          AND NOT (d.domain = $2 OR d.domain LIKE '%.' || $2)
          AND (c.domain IS NULL OR (NOT c.ok AND c.checked_at < $1::timestamptz - interval '5 minutes') OR c.checked_at < $1::timestamptz - interval '1 day')
        ORDER BY c.checked_at NULLS FIRST, d.domain
        LIMIT $3`,
      [now, this.env.PLATFORM_DOMAIN, limit],
    );
    for (const r of rows) {
      try {
        await this.verifyDomain(await this.journals.byId(r.journal_id), r.domain, { userId: null, role: null });
      } catch (error) {
        this.logger.warn(`domain check for ${r.domain} failed: ${(error as Error).message}`);
      }
    }
    return rows.length;
  }

  private async saveCheck(journalId: string, domain: string, state: DomainState, q: Queryable = this.db): Promise<void> {
    await q.query(
      `INSERT INTO domain_checks (journal_id, domain, checked_at, expected, resolved, ok, provider, records, message)
       VALUES ($1, $2, now(), $3, $4, $5, $6, $7, $8)
       ON CONFLICT (journal_id, domain) DO UPDATE
         SET checked_at = now(), expected = $3, resolved = $4, ok = $5, provider = $6, records = $7, message = $8`,
      [journalId, domain, state.expected, state.resolved, state.ok, this.domainProvider.kind, JSON.stringify(state.records), state.message],
    );
  }

  // Caddy's on-demand TLS asks before obtaining a certificate: only for a
  // journal's domain (not cancelled), or the platform's own.
  async tlsAllowed(domain: string): Promise<boolean> {
    const d = domain.toLowerCase();
    if (d === this.env.PLATFORM_DOMAIN || d === `www.${this.env.PLATFORM_DOMAIN}`) return true;
    const j = await this.journals.byDomain(d);
    return j !== undefined && j.status !== 'cancelled';
  }

  // --------------------------------------------------------- dashboard

  async dashboard(now: Date = new Date()): Promise<PlatformDashboard> {
    const { rows: counts } = await this.db.query<{ status: JournalStatus; n: number }>(
      'SELECT status, count(*)::int AS n FROM journals GROUP BY status',
    );
    const byStatus = Object.fromEntries(JOURNAL_STATUSES.map((s) => [s, 0])) as Record<JournalStatus, number>;
    for (const c of counts) byStatus[c.status] = c.n;
    // MRR: what active journals pay a month, yearly plans at a twelfth. In
    // Stripe mode only subscribed journals count; in manual mode every
    // active journal on a plan.
    const mrr = await this.db.one<{ cents: number }>(
      `SELECT coalesce(sum(CASE WHEN j.billing_interval = 'yearly' THEN p.yearly_price / 12.0 ELSE p.monthly_price END), 0)::int AS cents
         FROM journals j JOIN plans p ON p.code = j.plan
        WHERE j.status = 'active' AND ($1 OR j.stripe_subscription_id IS NOT NULL)`,
      [this.billing.mode() === 'manual'],
    );
    const { rows: trials } = await this.db.query<{ slug: string; name: string; trial_ends_at: Date }>(
      `SELECT slug, name, trial_ends_at FROM journals
        WHERE status = 'trial' AND trial_ends_at >= $1 AND trial_ends_at < $1 + interval '7 days' ORDER BY trial_ends_at`,
      [now],
    );
    const { rows: unpaid } = await this.db.query<{ slug: string; name: string; suspended_at: Date }>(
      `SELECT slug, name, suspended_at FROM journals WHERE status = 'suspended' AND suspended_reason = 'non_payment' ORDER BY suspended_at`,
    );
    return {
      by_status: byStatus,
      mrr_cents: mrr?.cents ?? 0,
      trials_ending_this_week: trials.map((t) => ({ ...t, trial_ends_at: t.trial_ends_at.toISOString() })),
      suspended_for_non_payment: unpaid.map((u) => ({ ...u, suspended_at: u.suspended_at.toISOString() })),
      billing_mode: this.billing.mode(),
    };
  }

  async auditLog(slug: string | undefined, page = 1) {
    const journal = slug ? await this.bySlug(slug) : null;
    const { rows } = await this.db.query(
      `SELECT e.id, e.occurred_at, j.slug AS journal, e.action, e.subject_type, e.subject_id, e.payload,
              coalesce(u.given_name || ' ' || u.family_name, 'system') AS actor
         FROM audit_events e LEFT JOIN users u ON u.id = e.actor_id LEFT JOIN journals j ON j.id = e.journal_id
        WHERE e.action LIKE 'platform.%' AND ($1::uuid IS NULL OR e.journal_id = $1)
        ORDER BY e.id DESC LIMIT 100 OFFSET $2`,
      [journal?.id ?? null, (page - 1) * 100],
    );
    return rows;
  }

  // ------------------------------------------------------ setup checklist

  // What a new journal's owner still has to do, shown on its /admin.
  async checklist(journalId: string): Promise<SetupChecklist> {
    const j = await this.journals.byId(journalId);
    const row = await this.db.one<{ issn: boolean; board: boolean; drafts: number; sections: boolean; verified: boolean }>(
      `SELECT
         (SELECT count(*) = 2 FROM journal_settings s WHERE s.journal_id = $1 AND s.key IN ('issn_online', 'issn_print')
             AND s.value::text NOT IN ('"0000-0000"', '""')) AS issn, -- preflight-allow: detects the placeholder
         EXISTS (SELECT 1 FROM board_members b WHERE b.journal_id = $1 AND b.visible) AS board,
         (SELECT count(*)::int FROM site_pages p WHERE p.journal_id = $1 AND p.body_markdown LIKE '[DRAFT%') AS drafts,
         EXISTS (SELECT 1 FROM sections x WHERE x.journal_id = $1) AS sections,
         EXISTS (SELECT 1 FROM domain_checks d WHERE d.journal_id = $1 AND d.ok AND d.domain <> $2) AS verified`,
      [journalId, `${j.slug}.${this.env.PLATFORM_DOMAIN}`],
    );
    const r = row!;
    return {
      items: [
        { key: 'issn', label: 'Enter the print and online ISSNs', done: r.issn, href: '/admin/config' },
        { key: 'sections', label: 'Create the journal’s sections', done: r.sections, href: '/admin/config' },
        { key: 'board', label: 'Add the editorial board', done: r.board, href: '/admin/board' },
        { key: 'policies', label: r.drafts > 0 ? `Write the policy pages (${r.drafts} still drafts)` : 'Write the policy pages', done: r.drafts === 0, href: '/admin/config' },
        { key: 'domain', label: 'Point the journal’s own domain here and verify it', done: r.verified, href: '/admin/billing' },
      ],
    };
  }

  private record(journalId: string, actor: Actor, action: string, payload: Record<string, unknown>, q?: Queryable) {
    return this.audit.record(
      { journalId, actorId: actor.userId, actorRole: actor.role === undefined ? 'platform_admin' : actor.role, action, subjectType: 'journal', subjectId: journalId, payload, meta: actor.meta },
      q,
    );
  }
}

// A provider's refusal as the api answers it.
function httpError(error: unknown): Error {
  if (!(error instanceof DomainProviderError)) return error as Error;
  if (error.status === 409) return new ConflictException(error.message);
  if (error.status === 422) return new UnprocessableEntityException(error.message);
  return new BadGatewayException(error.message);
}
