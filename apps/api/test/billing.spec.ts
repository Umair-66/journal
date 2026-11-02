import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BillingService } from '../src/platform/billing.service';
import { STRIPE_CLIENT, stripeSignatureHeader, type StripeClient } from '../src/platform/stripe';
import { createTestApp, createUser, login, loginAs, uniqueEmail, type TestApp } from './helpers';

// Phase 9, billing in Stripe mode: Checkout for a subscription, and the
// webhooks that move a journal's status — invoice.paid, payment_failed with
// a 7-day grace, subscription.deleted. Stripe itself is a recording mock.

const SECRET = 'whsec_test_billing';

class RecordingStripe implements StripeClient {
  calls: { method: 'GET' | 'POST'; path: string; form?: Record<string, string> }[] = [];
  async post<T>(path: string, form: Record<string, string>): Promise<T> {
    this.calls.push({ method: 'POST', path, form });
    if (path === '/v1/checkout/sessions') return { id: 'cs_test_1', url: 'https://checkout.stripe.test/cs_test_1' } as T;
    return { id: path.split('/').pop() } as T;
  }
  async get<T>(path: string): Promise<T> {
    this.calls.push({ method: 'GET', path });
    return { items: { data: [{ id: 'si_test_1' }] } } as T;
  }
}

const stripe = new RecordingStripe();
let t: TestApp;
let admin: Awaited<ReturnType<typeof loginAs>>['agent'];

async function journal(prices = true) {
  const slug = `bl-${randomBytes(3).toString('hex')}`;
  const res = await admin
    .post('/platform/journals')
    .send({ name: 'Journal of Billing Tests', slug, short_code: `B${randomBytes(3).toString('hex').toUpperCase().replace(/[^A-Z0-9]/g, 'Q')}`.slice(0, 7), plan: 'starter', owner_email: uniqueEmail('payer'), owner_given_name: 'Pay', owner_family_name: 'Er' })
    .expect(201);
  if (prices) await t.db.query(`UPDATE plans SET stripe_price_monthly = 'price_starter_m', stripe_price_yearly = 'price_starter_y' WHERE code = 'starter'`);
  const owner = await createUser(t.db, { roles: ['journal_manager', 'site_admin'], journal: slug, mfa: true });
  return { id: res.body.id as string, slug, owner: await login(t, owner) };
}

function event(type: string, object: Record<string, unknown>, id = `evt_${randomUUID()}`) {
  return JSON.stringify({ id, type, data: { object } });
}

function deliver(payload: string, signature = stripeSignatureHeader(payload, SECRET)) {
  return t.http().post('/platform/billing/webhook').set('content-type', 'application/json').set('stripe-signature', signature).send(payload);
}

const status = async (id: string) => (await t.db.one<{ status: string; suspended_reason: string | null }>('SELECT status, suspended_reason FROM journals WHERE id = $1', [id]))!;

beforeAll(async () => {
  process.env.STRIPE_SECRET_KEY = 'sk_test_billing';
  process.env.STRIPE_WEBHOOK_SECRET = SECRET;
  t = await createTestApp([[STRIPE_CLIENT, stripe]]);
  ({ agent: admin } = await loginAs(t, { roles: ['platform_admin'] }));
});
afterAll(async () => {
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  await t.db.query(`UPDATE plans SET stripe_price_monthly = NULL, stripe_price_yearly = NULL`);
  await t.close();
});

describe('checkout', () => {
  it('opens a Stripe Checkout session for the plan, naming the journal', async () => {
    const j = await journal();
    const res = await j.owner.post('/admin/billing/plan').set('x-journal', j.slug).send({ plan: 'starter', interval: 'yearly' }).expect(200);
    expect(res.body).toEqual({ url: 'https://checkout.stripe.test/cs_test_1', changed: false });
    const call = stripe.calls.at(-1)!;
    expect(call.path).toBe('/v1/checkout/sessions');
    expect(call.form).toMatchObject({
      mode: 'subscription',
      'line_items[0][price]': 'price_starter_y',
      client_reference_id: j.id,
      'metadata[journal_id]': j.id,
      'subscription_data[metadata][journal_id]': j.id,
    });
    expect(call.form!.success_url).toContain(`journal=${j.slug}`);
  });

  it('refuses a plan with no Stripe price for that interval', async () => {
    const j = await journal();
    await j.owner.post('/admin/billing/plan').set('x-journal', j.slug).send({ plan: 'society', interval: 'monthly' }).expect(422);
  });

  it('changes the plan on an existing subscription instead of a second checkout', async () => {
    const j = await journal();
    await t.db.query(`UPDATE journals SET stripe_subscription_id = 'sub_change' WHERE id = $1`, [j.id]);
    await t.db.query(`UPDATE plans SET stripe_price_monthly = 'price_standard_m' WHERE code = 'standard'`);
    const res = await j.owner.post('/admin/billing/plan').set('x-journal', j.slug).send({ plan: 'standard', interval: 'monthly' }).expect(200);
    expect(res.body).toEqual({ url: null, changed: true });
    expect(stripe.calls.at(-1)).toMatchObject({ path: '/v1/subscriptions/sub_change', form: { 'items[0][id]': 'si_test_1', 'items[0][price]': 'price_standard_m' } });
    expect((await t.db.one<{ plan: string }>('SELECT plan FROM journals WHERE id = $1', [j.id]))!.plan).toBe('standard');
  });
});

describe('webhooks', () => {
  it('refuses an unsigned or wrongly signed event (400) and changes nothing', async () => {
    const j = await journal();
    const payload = event('invoice.paid', { id: 'in_x', metadata: { journal_id: j.id } });
    await deliver(payload, 't=1,v1=deadbeef').expect(400);
    await t.http().post('/platform/billing/webhook').set('content-type', 'application/json').send(payload).expect(400);
    expect((await status(j.id)).status).toBe('trial');
  });

  it('takes a journal from trial through payment, failure, grace, suspension, payment and cancellation', async () => {
    const j = await journal();
    const sub = `sub_${randomBytes(4).toString('hex')}`;
    const cus = `cus_${randomBytes(4).toString('hex')}`;

    const completed = event('checkout.session.completed', { id: 'cs_1', customer: cus, subscription: sub, client_reference_id: j.id, metadata: { journal_id: j.id, plan: 'starter', interval: 'monthly' } });
    expect((await deliver(completed).expect(200)).body).toEqual({ received: true, applied: true });
    expect(await status(j.id)).toEqual({ status: 'active', suspended_reason: null });
    // The same event again: acknowledged, not applied twice.
    expect((await deliver(completed).expect(200)).body).toEqual({ received: true, applied: false });

    const invoice = (id: string, extra: Record<string, unknown> = {}) => ({
      id, customer: cus, subscription: sub, amount_paid: 4900, amount_due: 4900, currency: 'usd',
      period_start: 1793000000, period_end: 1795600000, hosted_invoice_url: `https://invoice.stripe.test/${id}`,
      subscription_details: { metadata: { journal_id: j.id } }, ...extra,
    });
    await deliver(event('invoice.paid', invoice('in_1', { status_transitions: { paid_at: 1793000100 } }))).expect(200);

    await deliver(event('invoice.payment_failed', invoice('in_2'))).expect(200);
    expect((await status(j.id)).status).toBe('active');
    const ownerEmail = (await t.db.one<{ email: string }>('SELECT u.email FROM journals j JOIN users u ON u.id = j.owner_user_id WHERE j.id = $1', [j.id]))!.email;
    expect(t.mail.to(ownerEmail).at(-1)!.subject).toBe('Journal of Billing Tests: A payment failed');

    // Inside the grace period nothing happens; after it, suspension.
    const billing = t.app.get(BillingService);
    expect((await billing.sweep(new Date(Date.now() + 6 * 86_400_000))).suspended).not.toContain(j.slug);
    expect((await billing.sweep(new Date(Date.now() + 8 * 86_400_000))).suspended).toContain(j.slug);
    expect(await status(j.id)).toEqual({ status: 'suspended', suspended_reason: 'non_payment' });
    await t.http().get('/public/site').set('x-journal', j.slug).expect(403);

    // Paying the invoice reinstates it.
    await deliver(event('invoice.paid', invoice('in_2', { status_transitions: { paid_at: 1793500000 } }))).expect(200);
    expect(await status(j.id)).toEqual({ status: 'active', suspended_reason: null });
    const invoices = (await j.owner.get('/admin/billing').set('x-journal', j.slug).expect(200)).body.invoices as { status: string; amount_cents: number }[];
    expect(invoices.map((i) => i.status).sort()).toEqual(['paid', 'paid']);

    await deliver(event('customer.subscription.deleted', { id: sub, customer: cus, metadata: { journal_id: j.id } })).expect(200);
    expect((await status(j.id)).status).toBe('cancelled');
    const { rows } = await t.db.query<{ action: string }>(`SELECT action FROM audit_events WHERE journal_id = $1 AND action LIKE 'platform.%' ORDER BY id`, [j.id]);
    expect(rows.map((r) => r.action)).toEqual([
      'platform.journal_created',
      'platform.subscribed',
      'platform.journal_active',
      'platform.invoice_paid',
      'platform.payment_failed',
      'platform.journal_suspended',
      'platform.invoice_paid',
      'platform.journal_reactivated',
      'platform.subscription_ended',
      'platform.journal_cancelled',
    ]);
  });

  it('does not lift a suspension the platform admin made by hand when an invoice is paid', async () => {
    const j = await journal();
    await admin.post(`/platform/journals/${j.slug}/suspend`).send({ reason: 'Terms of service review.' }).expect(204);
    await deliver(event('invoice.paid', { id: `in_${randomBytes(3).toString('hex')}`, amount_paid: 100, metadata: { journal_id: j.id } })).expect(200);
    expect(await status(j.id)).toEqual({ status: 'suspended', suspended_reason: 'manual' });
  });

  it('suspends a trial that ended without a subscription', async () => {
    const j = await journal(false);
    await t.db.query(`UPDATE journals SET trial_ends_at = now() - interval '1 hour' WHERE id = $1`, [j.id]);
    await t.app.get(BillingService).sweep();
    expect(await status(j.id)).toEqual({ status: 'suspended', suspended_reason: 'trial_expired' });
  });

  it('acknowledges an event that is not one of ours, applying nothing', async () => {
    const res = await deliver(event('invoice.paid', { id: 'in_foreign', customer: 'cus_unknown' })).expect(200);
    expect(res.body).toEqual({ received: true, applied: false });
  });

  it('refuses the manual-mode status override while Stripe drives status', async () => {
    const j = await journal();
    await admin.put(`/platform/journals/${j.slug}/status`).send({ status: 'active', reason: 'Testing the override.' }).expect(409);
  });

  it('counts only subscribed journals in MRR', async () => {
    const before = (await admin.get('/platform/dashboard').expect(200)).body;
    expect(before.billing_mode).toBe('stripe');
    const j = await journal();
    await t.db.query(`UPDATE journals SET status = 'active' WHERE id = $1`, [j.id]);
    expect((await admin.get('/platform/dashboard').expect(200)).body.mrr_cents).toBe(before.mrr_cents);
    await t.db.query(`UPDATE journals SET stripe_subscription_id = $2, billing_interval = 'monthly' WHERE id = $1`, [j.id, `sub_${randomBytes(4).toString('hex')}`]);
    expect((await admin.get('/platform/dashboard').expect(200)).body.mrr_cents).toBe(before.mrr_cents + 4900);
  });
});
