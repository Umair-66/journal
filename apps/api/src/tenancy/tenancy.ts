import {
  ConflictException,
  createParamDecorator,
  type ExecutionContext,
  Global,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  SetMetadata,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { ApiEnv, BillingInterval, JournalStatus, SuspendedReason } from '@jbi/shared';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';

// Phase 9 — tenant resolution. Every request is resolved to at most one
// journal, from its Host, before any guard or controller runs:
//
//   - a journal's primary or extra domain → that journal;
//   - a platform host (PLATFORM_DOMAIN, localhost, PLATFORM_HOSTS) → the
//     journal named by the X-Journal header or ?journal=, else
//     DEFAULT_JOURNAL, else none (only platform routes answer);
//   - <slug>.<PLATFORM_DOMAIN> is a journal's primary domain like any other;
//   - any other host → 404 for every route.
//
// The journal is then passed explicitly: services take a journal id as a
// required parameter (most through AuthContext.journalId), never a global.

export interface Journal {
  id: string;
  slug: string;
  name: string;
  short_code: string;
  primary_domain: string;
  extra_domains: string[];
  status: JournalStatus;
  plan: string | null;
  owner_user_id: string | null;
  created_at: Date;
  trial_ends_at: Date | null;
  suspended_reason: SuspendedReason | null;
  suspended_at: Date | null;
  cancelled_at: Date | null;
  billing_interval: BillingInterval | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  payment_failed_at: Date | null;
}

export type TenantRequest = Request & { journal?: Journal; journalUnknownHost?: boolean };

// /health and /health/ready (health.controller.ts), and /internal/cron
// (jobs.module.ts, behind its own bearer secret): answered on any host, as
// hosting platforms and schedulers call the deployment by its own name.
const HEALTH_PATH = /^\/(health(\/ready)?|internal\/cron)\/?$/;

export const JOURNAL_COLUMNS = `id, slug, name, short_code, primary_domain, extra_domains, status, plan,
  owner_user_id, created_at, trial_ends_at, suspended_reason, suspended_at, cancelled_at,
  billing_interval, stripe_customer_id, stripe_subscription_id, payment_failed_at`;

// Route metadata: the route belongs to the platform, not to a journal, and
// answers on any platform host with or without one.
export const PLATFORM_ROUTE = 'jbi:platform-route';
export const PlatformRoute = () => SetMetadata(PLATFORM_ROUTE, true);
// On a handler, undoes a class-level @PlatformRoute: this route needs a journal.
export const JournalRoute = () => SetMetadata(PLATFORM_ROUTE, false);

// Route metadata: still answers while the journal is suspended or cancelled
// (the journal's status itself, sign-out, the signed-in user).
export const ALLOW_SUSPENDED = 'jbi:allow-suspended';
export const AllowSuspended = () => SetMetadata(ALLOW_SUSPENDED, true);

export function journalIsOpen(journal: Pick<Journal, 'status'>): boolean {
  return journal.status === 'trial' || journal.status === 'active';
}

@Injectable()
export class JournalsService {
  private readonly platformHosts: Set<string>;

  constructor(
    private readonly db: Database,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {
    this.platformHosts = new Set(
      [env.PLATFORM_DOMAIN, ...env.PLATFORM_HOSTS.split(',')].map((h) => h.trim().toLowerCase()).filter(Boolean),
    );
  }

  isPlatformHost(host: string): boolean {
    return this.platformHosts.has(host.toLowerCase());
  }

  async byDomain(domain: string, q: Queryable = this.db): Promise<Journal | undefined> {
    const d = domain.toLowerCase();
    return this.db.one<Journal>(
      `SELECT ${JOURNAL_COLUMNS} FROM journals WHERE primary_domain = $1 OR $1 = ANY (extra_domains)`,
      [d],
      q,
    );
  }

  async bySlug(slug: string, q: Queryable = this.db): Promise<Journal | undefined> {
    return this.db.one<Journal>(`SELECT ${JOURNAL_COLUMNS} FROM journals WHERE slug = $1`, [slug.toLowerCase()], q);
  }

  async byId(id: string, q: Queryable = this.db): Promise<Journal> {
    const journal = await this.db.one<Journal>(`SELECT ${JOURNAL_COLUMNS} FROM journals WHERE id = $1`, [id], q);
    if (!journal) throw new NotFoundException('No such journal');
    return journal;
  }

  // The journal's plan may cap its people (max_users): anyone holding a role
  // on it. Adding someone who already holds one is always allowed.
  async assertCanAddMember(journalId: string, userId: string | null, q: Queryable = this.db): Promise<void> {
    const row = await this.db.one<{ cap: number | null; members: number; member: boolean }>(
      `SELECT p.max_users AS cap,
              (SELECT count(DISTINCT r.user_id)::int FROM user_roles r WHERE r.journal_id = j.id) AS members,
              EXISTS (SELECT 1 FROM user_roles r WHERE r.journal_id = j.id AND r.user_id = $2) AS member
         FROM journals j LEFT JOIN plans p ON p.code = j.plan WHERE j.id = $1`,
      [journalId, userId],
      q,
    );
    if (!row || row.cap === null || row.member || row.members < row.cap) return;
    throw new ConflictException({
      code: 'plan_limit',
      message: `The journal's plan allows ${row.cap} people, and it has ${row.members}. The journal's owner can change the plan.`,
    });
  }

  // Journals whose work goes on: in trial or active. A suspended or
  // cancelled journal's jobs pause; its data stays.
  async openJournalIds(q: Queryable = this.db): Promise<string[]> {
    const { rows } = await q.query<{ id: string }>(
      `SELECT id FROM journals WHERE status IN ('trial', 'active') ORDER BY created_at, id`,
    );
    return rows.map((r) => r.id);
  }

  // The journal a request is for, or null for a platform host naming none;
  // undefined for a host that is neither.
  async resolve(host: string, selector: string | undefined): Promise<Journal | null | undefined> {
    const h = host.toLowerCase();
    if (this.isPlatformHost(h)) {
      const slug = selector?.trim() || this.env.DEFAULT_JOURNAL;
      if (!slug) return null;
      return (await this.bySlug(slug)) ?? undefined;
    }
    return this.byDomain(h);
  }

  // The journal whose site an Origin is: one of its domains (https only in
  // production). Undefined for anything else, the platform's own included.
  async byOrigin(origin: string | undefined): Promise<Journal | undefined> {
    if (!origin) return undefined;
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      return undefined;
    }
    if (this.env.NODE_ENV === 'production' && url.protocol !== 'https:') return undefined;
    if (this.isPlatformHost(url.hostname)) return undefined;
    return this.byDomain(url.hostname);
  }

  // The base URL of a journal's site: its domain in production; elsewhere
  // WEB_URL, naming the journal by ?journal= unless it is the default one.
  link(journal: Pick<Journal, 'slug' | 'primary_domain'>, path: string): string {
    if (this.env.NODE_ENV === 'production') return `https://${journal.primary_domain}${path}`;
    const base = `${this.env.WEB_URL}${path}`;
    if (journal.slug === this.env.DEFAULT_JOURNAL) return base;
    const [beforeHash, hash] = base.split('#', 2) as [string, string | undefined];
    const joined = `${beforeHash}${beforeHash.includes('?') ? '&' : '?'}journal=${encodeURIComponent(journal.slug)}`;
    return hash === undefined ? joined : `${joined}#${hash}`;
  }

  platformDomain(): string {
    return this.env.PLATFORM_DOMAIN;
  }

  // The platform's own pages (/platform, /start).
  platformLink(path: string): string {
    if (this.env.NODE_ENV === 'production') return `https://${this.env.PLATFORM_DOMAIN}${path}`;
    return `${this.env.WEB_URL}${path}`;
  }

  // Express middleware: attaches req.journal before Nest's guards run. An
  // unknown host gets 404 here, for every route but the health checks: a
  // hosting platform asks those on whatever name it likes (Render: the
  // service's onrender.com name, sometimes localhost:<PORT>), and they name
  // no journal anyway.
  middleware() {
    return async (req: TenantRequest, res: Response, next: NextFunction) => {
      if (HEALTH_PATH.test(req.path)) return next();
      try {
        const selector = req.get('x-journal') ?? (typeof req.query?.journal === 'string' ? req.query.journal : undefined);
        const host = req.hostname ?? '';
        // A browser calling the api's own host directly from a journal's
        // page (cross-origin, CORS) is for the journal its Origin names:
        // browsers set Origin, pages cannot.
        const fromOrigin = !selector && this.isPlatformHost(host) ? await this.byOrigin(req.get('origin')) : undefined;
        const journal = fromOrigin ?? (await this.resolve(host, selector));
        if (journal === undefined) {
          res.status(404).json({ statusCode: 404, message: 'No journal at this address', code: 'unknown_journal' });
          return;
        }
        if (journal) req.journal = journal;
        next();
      } catch (error) {
        next(error);
      }
    };
  }
}

// The current request's journal. 404 on a platform host that names none —
// though the AuthGuard has already refused such a request on a journal route.
export const CurrentJournal = createParamDecorator((_: unknown, ctx: ExecutionContext): Journal => {
  const journal = ctx.switchToHttp().getRequest<TenantRequest>().journal;
  if (!journal) throw new NotFoundException({ message: 'No journal at this address', code: 'unknown_journal' });
  return journal;
});

export const JournalId = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const journal = ctx.switchToHttp().getRequest<TenantRequest>().journal;
  if (!journal) throw new NotFoundException({ message: 'No journal at this address', code: 'unknown_journal' });
  return journal.id;
});

@Global()
@Module({ providers: [JournalsService], exports: [JournalsService] })
export class TenancyModule {}
