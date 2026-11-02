import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  GRACE_DAYS,
  type ApiEnv,
  type BillingInterval,
  type InvoiceView,
  type JournalStatus,
  type PlanView,
  type SuspendedReason,
} from '@jbi/shared';
import { AuditService } from '../audit/audit.service';
import type { RequestMeta } from '../common/request';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { JournalsService, type Journal } from '../tenancy/tenancy';
import { STRIPE_CLIENT, type StripeClient, verifyStripeSignature } from './stripe';

interface PlanRow {
  code: string;
  name: string;
  monthly_price: number;
  yearly_price: number;
  max_articles_per_year: number | null;
  max_users: number | null;
  stripe_price_monthly: string | null;
  stripe_price_yearly: string | null;
  active: boolean;
}

// What a Stripe event carries that billing reads. Only these fields.
interface StripeObject {
  id: string;
  object?: string;
  customer?: string | null;
  subscription?: string | null;
  client_reference_id?: string | null;
  metadata?: Record<string, string> | null;
  subscription_details?: { metadata?: Record<string, string> | null } | null;
  amount_paid?: number;
  amount_due?: number;
  currency?: string;
  hosted_invoice_url?: string | null;
  period_start?: number;
  period_end?: number;
  status?: string;
  status_transitions?: { paid_at?: number | null } | null;
}

export interface StripeEvent {
  id: string;
  type: string;
  data: { object: StripeObject };
}

const unix = (s: number | null | undefined) => (s ? new Date(s * 1000) : null);

// Billing (Phase 9). Two modes:
//   stripe  STRIPE_SECRET_KEY set: owners subscribe through Stripe Checkout,
//           and Stripe's webhooks move the journal's status — invoice.paid
//           (active), invoice.payment_failed (a 7-day grace period, then
//           suspended), customer.subscription.deleted (cancelled);
//   manual  no key: nothing is charged, and the platform admin sets each
//           journal's status by hand.
// Every change of a journal's status is audited against that journal.
@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);

  constructor(
    private readonly db: Database,
    private readonly journals: JournalsService,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
    @Inject(STRIPE_CLIENT) private readonly stripe: StripeClient,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  mode(): 'stripe' | 'manual' {
    return this.env.STRIPE_SECRET_KEY ? 'stripe' : 'manual';
  }

  // ------------------------------------------------------------- plans

  async plans(q: Queryable = this.db): Promise<PlanView[]> {
    const { rows } = await q.query<PlanRow>('SELECT * FROM plans WHERE active ORDER BY sort_order, code');
    return rows.map((p) => this.planView(p));
  }

  private planView(p: PlanRow): PlanView {
    return {
      code: p.code,
      name: p.name,
      monthly_price: p.monthly_price,
      yearly_price: p.yearly_price,
      max_articles_per_year: p.max_articles_per_year,
      max_users: p.max_users,
      checkout_monthly: this.mode() === 'stripe' && p.stripe_price_monthly !== null,
      checkout_yearly: this.mode() === 'stripe' && p.stripe_price_yearly !== null,
    };
  }

  private async plan(code: string, q: Queryable = this.db): Promise<PlanRow> {
    const plan = await this.db.one<PlanRow>('SELECT * FROM plans WHERE code = $1 AND active', [code], q);
    if (!plan) throw new UnprocessableEntityException('No such plan');
    return plan;
  }

  async invoices(journalId: string): Promise<InvoiceView[]> {
    const { rows } = await this.db.query<{
      id: string; amount_cents: number; currency: string; status: InvoiceView['status']; period_start: Date | null;
      period_end: Date | null; hosted_invoice_url: string | null; paid_at: Date | null; created_at: Date;
    }>(
      `SELECT id, amount_cents, currency, status, period_start, period_end, hosted_invoice_url, paid_at, created_at
         FROM invoices WHERE journal_id = $1 ORDER BY created_at DESC LIMIT 200`,
      [journalId],
    );
    return rows.map((r) => ({
      ...r,
      period_start: r.period_start?.toISOString() ?? null,
      period_end: r.period_end?.toISOString() ?? null,
      paid_at: r.paid_at?.toISOString() ?? null,
      created_at: r.created_at.toISOString(),
    }));
  }

  // ---------------------------------------------------------- checkout

  // A Stripe Checkout session for the journal's subscription to a plan. A
  // journal already subscribed changes plan on its subscription instead.
  async checkout(
    journal: Journal,
    planCode: string,
    interval: BillingInterval,
    actor: { userId: string; meta?: RequestMeta },
  ): Promise<{ url: string | null; changed: boolean }> {
    if (this.mode() === 'manual') {
      throw new ConflictException({ code: 'billing_manual', message: 'Billing is handled by the platform administrator; there is nothing to pay online.' });
    }
    if (journal.status === 'cancelled') throw new ConflictException('This journal is closed');
    const plan = await this.plan(planCode);
    const price = interval === 'yearly' ? plan.stripe_price_yearly : plan.stripe_price_monthly;
    if (!price) throw new UnprocessableEntityException(`The ${plan.name} plan cannot be bought ${interval} online yet`);

    if (journal.stripe_subscription_id) {
      const sub = await this.stripe.get<{ items: { data: { id: string }[] } }>(`/v1/subscriptions/${encodeURIComponent(journal.stripe_subscription_id)}`);
      const item = sub.items.data[0]?.id;
      if (!item) throw new ConflictException('The subscription has no plan item to change');
      await this.stripe.post(`/v1/subscriptions/${encodeURIComponent(journal.stripe_subscription_id)}`, {
        'items[0][id]': item,
        'items[0][price]': price,
        proration_behavior: 'create_prorations',
        'metadata[journal_id]': journal.id,
        'metadata[plan]': plan.code,
      });
      await this.db.tx(async (q) => {
        await q.query('UPDATE journals SET plan = $2, billing_interval = $3 WHERE id = $1', [journal.id, plan.code, interval]);
        await this.record(journal.id, actor, 'platform.plan_changed', { from: journal.plan, to: plan.code, interval }, q);
      });
      return { url: null, changed: true };
    }

    const owner = journal.owner_user_id
      ? await this.db.one<{ email: string }>('SELECT email FROM users WHERE id = $1', [journal.owner_user_id])
      : undefined;
    const form: Record<string, string> = {
      mode: 'subscription',
      'line_items[0][price]': price,
      'line_items[0][quantity]': '1',
      client_reference_id: journal.id,
      'metadata[journal_id]': journal.id,
      'metadata[plan]': plan.code,
      'metadata[interval]': interval,
      'subscription_data[metadata][journal_id]': journal.id,
      'subscription_data[metadata][plan]': plan.code,
      success_url: this.journals.link(journal, '/admin/billing?checkout=done'),
      cancel_url: this.journals.link(journal, '/admin/billing?checkout=cancelled'),
    };
    if (journal.stripe_customer_id) form.customer = journal.stripe_customer_id;
    else if (owner) form.customer_email = owner.email;
    const session = await this.stripe.post<{ id: string; url: string }>('/v1/checkout/sessions', form);
    await this.record(journal.id, actor, 'platform.checkout_started', { plan: plan.code, interval, session_id: session.id });
    return { url: session.url, changed: false };
  }

  // Manual mode: an owner's change of plan takes effect at once; the
  // platform admin invoices it by hand.
  async changePlanManually(journal: Journal, planCode: string, interval: BillingInterval, actor: { userId: string; meta?: RequestMeta }) {
    if (this.mode() !== 'manual') throw new ConflictException('Change the plan through checkout');
    if (journal.status === 'cancelled') throw new ConflictException('This journal is closed');
    const plan = await this.plan(planCode);
    await this.db.tx(async (q) => {
      await q.query('UPDATE journals SET plan = $2, billing_interval = $3 WHERE id = $1', [journal.id, plan.code, interval]);
      await this.record(journal.id, actor, 'platform.plan_changed', { from: journal.plan, to: plan.code, interval, mode: 'manual' }, q);
    });
  }

  // ----------------------------------------------------------- webhook

  // Verifies the signature, then applies the event once: an event id seen
  // before is acknowledged and not applied again (Stripe retries).
  async webhook(raw: Buffer | undefined, signature: string | undefined, now: Date = new Date()): Promise<{ received: true; applied: boolean }> {
    if (this.mode() === 'manual' || !this.env.STRIPE_WEBHOOK_SECRET) throw new NotFoundException();
    if (!raw || !verifyStripeSignature(raw, signature, this.env.STRIPE_WEBHOOK_SECRET, now)) {
      throw new BadRequestException('Invalid Stripe signature');
    }
    let event: StripeEvent;
    try {
      event = JSON.parse(raw.toString('utf8')) as StripeEvent;
    } catch {
      throw new BadRequestException('Not JSON');
    }
    if (typeof event?.id !== 'string' || typeof event.type !== 'string' || !event.data?.object) throw new BadRequestException('Not a Stripe event');
    const journal = await this.journalFor(event.data.object);
    if (!journal) {
      // Not one of ours (another product on the same Stripe account): 200,
      // so Stripe stops retrying.
      this.logger.warn(`stripe ${event.type} ${event.id}: no journal`);
      return { received: true, applied: false };
    }
    // FOR NO KEY UPDATE, not FOR UPDATE: rows that reference the journal
    // (mail logs, audit events) may still be written meanwhile. Mail to the
    // owner goes once the change has committed.
    const mail: (() => Promise<void>)[] = [];
    const result = await this.db.tx(async (q) => {
      const { rowCount } = await q.query(
        'INSERT INTO billing_events (stripe_event_id, journal_id, type) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [event.id, journal.id, event.type],
      );
      if (!rowCount) return { received: true as const, applied: false };
      const locked = (await this.db.one<Journal>('SELECT * FROM journals WHERE id = $1 FOR NO KEY UPDATE', [journal.id], q))!;
      await this.apply(locked, event, now, q, mail);
      return { received: true as const, applied: true };
    });
    for (const send of mail) await send();
    return result;
  }

  private async journalFor(o: StripeObject): Promise<Journal | undefined> {
    const id = o.metadata?.journal_id ?? o.subscription_details?.metadata?.journal_id ?? o.client_reference_id ?? null;
    if (id && /^[0-9a-f-]{36}$/i.test(id)) {
      try {
        return await this.journals.byId(id);
      } catch {
        // fall through to the customer
      }
    }
    if (o.customer) {
      const row = await this.db.one<{ id: string }>('SELECT id FROM journals WHERE stripe_customer_id = $1', [o.customer]);
      if (row) return this.journals.byId(row.id);
    }
    return undefined;
  }

  private async apply(j: Journal, event: StripeEvent, now: Date, q: Queryable, mail: (() => Promise<void>)[]): Promise<void> {
    const o = event.data.object;
    const system = { userId: null };
    switch (event.type) {
      case 'checkout.session.completed': {
        const plan = o.metadata?.plan ?? j.plan;
        const interval = o.metadata?.interval === 'yearly' ? 'yearly' : 'monthly';
        await q.query(
          `UPDATE journals SET stripe_customer_id = coalesce($2, stripe_customer_id), stripe_subscription_id = coalesce($3, stripe_subscription_id),
                  plan = coalesce($4, plan), billing_interval = $5, payment_failed_at = NULL WHERE id = $1`,
          [j.id, o.customer ?? null, o.subscription ?? null, plan, interval],
        );
        await this.record(j.id, system, 'platform.subscribed', { plan, interval, subscription: o.subscription, event: event.id }, q);
        await this.setStatus(j, 'active', null, system, `Subscribed to ${plan}`, q);
        return;
      }
      case 'invoice.paid': {
        await this.upsertInvoice(j.id, o, 'paid', q);
        await q.query('UPDATE journals SET payment_failed_at = NULL, stripe_customer_id = coalesce(stripe_customer_id, $2) WHERE id = $1', [j.id, o.customer ?? null]);
        await this.record(j.id, system, 'platform.invoice_paid', { invoice: o.id, amount_cents: o.amount_paid ?? 0, event: event.id }, q);
        // Paying lifts a suspension for non-payment, never one made by hand.
        if (j.status === 'trial' || (j.status === 'suspended' && j.suspended_reason !== 'manual')) {
          await this.setStatus(j, 'active', null, system, 'Invoice paid', q);
        }
        return;
      }
      case 'invoice.payment_failed': {
        await this.upsertInvoice(j.id, o, 'failed', q);
        await q.query('UPDATE journals SET payment_failed_at = coalesce(payment_failed_at, $2) WHERE id = $1', [j.id, now]);
        await this.record(j.id, system, 'platform.payment_failed', { invoice: o.id, amount_cents: o.amount_due ?? 0, grace_days: GRACE_DAYS, event: event.id }, q);
        mail.push(() =>
          this.tellOwner(j, 'A payment failed', `Stripe could not take the payment for invoice ${o.id}. The journal stays open for ${GRACE_DAYS} days while it is retried; after that it is suspended until the invoice is paid.`),
        );
        return;
      }
      case 'customer.subscription.deleted': {
        await q.query('UPDATE journals SET stripe_subscription_id = NULL WHERE id = $1 AND stripe_subscription_id = $2', [j.id, o.id]);
        await this.record(j.id, system, 'platform.subscription_ended', { subscription: o.id, event: event.id }, q);
        if (j.status !== 'cancelled') await this.setStatus(j, 'cancelled', null, system, 'Subscription ended', q);
        return;
      }
      default:
        await this.record(j.id, system, 'platform.stripe_event_ignored', { type: event.type, event: event.id }, q);
    }
  }

  private async upsertInvoice(journalId: string, o: StripeObject, status: 'paid' | 'failed', q: Queryable): Promise<void> {
    await q.query(
      `INSERT INTO invoices (journal_id, stripe_invoice_id, amount_cents, currency, status, period_start, period_end, hosted_invoice_url, paid_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (stripe_invoice_id) DO UPDATE
          SET status = CASE WHEN invoices.status = 'paid' THEN 'paid' ELSE excluded.status END,
              amount_cents = excluded.amount_cents, hosted_invoice_url = coalesce(excluded.hosted_invoice_url, invoices.hosted_invoice_url),
              paid_at = coalesce(invoices.paid_at, excluded.paid_at)
        WHERE invoices.journal_id = excluded.journal_id`,
      [
        journalId,
        o.id,
        status === 'paid' ? (o.amount_paid ?? 0) : (o.amount_due ?? 0),
        o.currency ?? 'usd',
        status,
        unix(o.period_start),
        unix(o.period_end),
        o.hosted_invoice_url ?? null,
        status === 'paid' ? (unix(o.status_transitions?.paid_at) ?? new Date()) : null,
      ],
    );
  }

  // ----------------------------------------------------------- status

  // The one place a journal's status changes. Suspension and cancellation
  // keep every row; reactivation clears the suspension.
  async setStatus(
    j: Journal,
    status: JournalStatus,
    reason: SuspendedReason | null,
    actor: { userId: string | null; meta?: RequestMeta },
    note: string,
    q: Queryable,
  ): Promise<void> {
    if (j.status === status && (status !== 'suspended' || j.suspended_reason === reason)) return;
    await q.query(
      `UPDATE journals
          SET status = $2::journal_status,
              suspended_reason = CASE WHEN $2 = 'suspended' THEN $3 ELSE NULL END,
              suspended_at = CASE WHEN $2 = 'suspended' THEN now() ELSE NULL END,
              cancelled_at = CASE WHEN $2 = 'cancelled' THEN coalesce(cancelled_at, now()) ELSE NULL END
        WHERE id = $1`,
      [j.id, status, reason],
    );
    await this.record(j.id, actor, `platform.journal_${(status === 'active' || status === 'trial') && (j.status === 'suspended' || j.status === 'cancelled') ? 'reactivated' : status}`, {
      from: j.status,
      to: status,
      reason,
      note,
    }, q);
  }

  // The hourly sweep (stripe mode only; in manual mode the platform admin
  // decides): a failed payment past its grace period suspends the journal,
  // and so does a trial that ended without a subscription.
  async sweep(now: Date = new Date()): Promise<{ suspended: string[] }> {
    if (this.mode() === 'manual') return { suspended: [] };
    const { rows } = await this.db.query<Journal & { why: SuspendedReason }>(
      `SELECT *, CASE WHEN status = 'trial' THEN 'trial_expired' ELSE 'non_payment' END AS why FROM journals
        WHERE (status = 'active' AND payment_failed_at IS NOT NULL AND payment_failed_at <= $1::timestamptz - make_interval(days => $2))
           OR (status = 'trial' AND trial_ends_at <= $1::timestamptz AND stripe_subscription_id IS NULL)`,
      [now, GRACE_DAYS],
    );
    for (const j of rows) {
      await this.db.tx((q) =>
        this.setStatus(j, 'suspended', j.why, { userId: null }, j.why === 'trial_expired' ? 'The trial ended without a subscription' : `Unpaid ${GRACE_DAYS} days after a failed payment`, q),
      );
      await this.tellOwner(
        j,
        'The journal is suspended',
        j.why === 'trial_expired'
          ? 'The free trial has ended. Readers see a notice instead of the journal, and no work can be done until a plan is chosen. Nothing has been deleted.'
          : `The invoice is still unpaid ${GRACE_DAYS} days after the payment failed. Readers see a notice instead of the journal until it is paid. Nothing has been deleted.`,
      );
    }
    if (rows.length) this.logger.warn(`billing: suspended ${rows.map((r) => r.slug).join(', ')}`);
    return { suspended: rows.map((r) => r.slug) };
  }

  private async tellOwner(j: Journal, event: string, detail: string): Promise<void> {
    if (!j.owner_user_id) return;
    const link = this.journals.link(j, '/admin/billing');
    await this.notify.user(j.id, j.owner_user_id, 'billing_notice', () => ({ event, detail, link }));
  }

  private record(
    journalId: string,
    actor: { userId: string | null; meta?: RequestMeta },
    action: string,
    payload: Record<string, unknown>,
    q?: Queryable,
  ) {
    return this.audit.record(
      { journalId, actorId: actor.userId, actorRole: null, action, subjectType: 'journal', subjectId: journalId, payload, meta: actor.meta },
      q,
    );
  }
}
