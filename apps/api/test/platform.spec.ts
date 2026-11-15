import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DNS_RESOLVER } from '../src/platform/platform.service';
import { PublicationService } from '../src/publishing/publication.service';
import { RemindersService } from '../src/jobs/reminders.service';
import { createTestApp, createUser, login, loginAs, PASSWORD, uniqueEmail, type TestApp } from './helpers';
import { createArticle } from './publishing-fixtures';

// Phase 9: the platform portal (/platform), journal sign-up (/start), each
// journal owner's self-service, and Caddy's certificate question. Billing
// here runs in manual mode (no Stripe key); billing.spec.ts runs Stripe.

const dns = new Map<string, string[]>();
let t: TestApp;
let admin: Awaited<ReturnType<typeof loginAs>>['agent'];

const slug = () => `pf-${randomBytes(3).toString('hex')}`;
const code = () => `P${randomBytes(3).toString('hex').toUpperCase().replace(/[^A-Z0-9]/g, 'Q')}`.slice(0, 7);

async function createJournal(overrides: Record<string, unknown> = {}) {
  const body = { name: 'Journal of Platform Tests', slug: slug(), short_code: code(), plan: 'starter', owner_email: uniqueEmail('owner'), owner_given_name: 'Olu', owner_family_name: 'Owner', ...overrides };
  const res = await admin.post('/platform/journals').send(body).expect(201);
  return { ...body, ...res.body } as typeof body & { id: string; primary_domain: string; new_account: boolean };
}

beforeAll(async () => {
  // The Caddy path (DOMAIN_PROVIDER=caddy); domains-vercel.spec.ts covers Vercel.
  process.env.DOMAIN_PROVIDER = 'caddy';
  process.env.SERVER_IPS = '203.0.113.10';
  t = await createTestApp([[DNS_RESOLVER, async (d: string) => dns.get(d) ?? []]]);
  ({ agent: admin } = await loginAs(t, { roles: ['platform_admin'] }));
});
afterAll(async () => {
  delete process.env.SERVER_IPS;
  delete process.env.DOMAIN_PROVIDER;
  await t.close();
});

describe('the platform portal’s guard', () => {
  it('is for platform admins only: 401 anonymous, 403 for a journal’s own admin, 403 before MFA', async () => {
    await t.http().get('/platform/journals').expect(401);
    const { agent: jm } = await loginAs(t, { roles: ['journal_manager', 'site_admin'] });
    await jm.get('/platform/journals').expect(403);
    await jm.get('/platform/dashboard').expect(403);
    const pa = await createUser(t.db, { roles: ['platform_admin'], mfa: true });
    const noMfa = await login(t, pa, { mfa: false });
    const res = await noMfa.get('/platform/journals').expect(403);
    expect(res.body.code).toBe('mfa_verification_required');
  });

  it('gives a platform admin no editorial role inside a journal', async () => {
    const me = await admin.get('/auth/me').expect(200);
    expect(me.body.platform_admin).toBe(true);
    expect(me.body.roles.map((r: { role: string }) => r.role)).toEqual(['platform_admin']);
    await admin.get('/admin/submissions').expect(403);
    await admin.get('/editorial/queue').expect(403);
  });

  it('answers on the platform’s own domain', async () => {
    await admin.get('/platform/journals').set('Host', 'platform.test').expect(200);
    // DEFAULT_JOURNAL is set in the tests, so the platform host also serves
    // JBI, where a platform admin holds no role.
    await admin.get('/admin/submissions').set('Host', 'platform.test').expect(403);
  });
});

describe('journals', () => {
  it('creates a journal in a 30-day trial, invites its owner and audits it', async () => {
    const j = await createJournal();
    expect(j.primary_domain).toBe(`${j.slug}.platform.test`);
    const row = await t.db.one<{ status: string; days: number; plan: string; owner_user_id: string }>(
      `SELECT status, round(extract(epoch FROM trial_ends_at - created_at) / 86400)::int AS days, plan, owner_user_id FROM journals WHERE id = $1`,
      [j.id],
    );
    expect(row).toMatchObject({ status: 'trial', days: 30, plan: 'starter' });
    const roles = await t.db.query<{ role: string }>('SELECT role FROM user_roles WHERE user_id = $1 AND journal_id = $2 ORDER BY role', [row!.owner_user_id, j.id]);
    expect(roles.rows.map((r) => r.role).sort()).toEqual(['journal_manager', 'site_admin']);
    const mail = t.mail.to(j.owner_email).at(-1)!;
    expect(mail.subject).toBe('Journal of Platform Tests is ready to set up');
    expect(mail.text).toMatch(/reset-password\?token=[^&\s]+&journal=pf-[a-f0-9]+&next=%2Fadmin/);
    const audit = await t.db.one<{ journal_id: string; actor_role: string }>(
      `SELECT journal_id, actor_role FROM audit_events WHERE action = 'platform.journal_created' AND subject_id = $1`,
      [j.id],
    );
    expect(audit).toEqual({ journal_id: j.id, actor_role: 'platform_admin' });
  });

  it('lets the invited owner set a password and reach the journal’s admin with its checklist', async () => {
    const j = await createJournal();
    const link = new URL(t.mail.lastLink(j.owner_email));
    const token = link.searchParams.get('token')!;
    await t.http().post('/auth/password-reset').set('x-journal', j.slug).send({ token, password: PASSWORD }).expect(204);
    const owner = t.agent();
    await owner.post('/auth/login').set('x-journal', j.slug).send({ email: j.owner_email, password: PASSWORD }).expect(200);
    // Staff roles need MFA first.
    expect((await owner.get('/admin/setup').set('x-journal', j.slug).expect(403)).body.code).toBe('mfa_enrolment_required');
  });

  it('refuses a taken slug or short code, a reserved slug and an unknown plan', async () => {
    const j = await createJournal();
    await admin.post('/platform/journals').send({ name: 'Another journal', slug: j.slug, short_code: code(), plan: 'starter', owner_email: uniqueEmail(), owner_given_name: 'A', owner_family_name: 'B' }).expect(409);
    await admin.post('/platform/journals').send({ name: 'Another journal', slug: slug(), short_code: j.short_code, plan: 'starter', owner_email: uniqueEmail(), owner_given_name: 'A', owner_family_name: 'B' }).expect(409);
    await admin.post('/platform/journals').send({ name: 'Another journal', slug: 'platform', short_code: code(), plan: 'starter', owner_email: uniqueEmail(), owner_given_name: 'A', owner_family_name: 'B' }).expect(400);
    await admin.post('/platform/journals').send({ name: 'Another journal', slug: slug(), short_code: code(), plan: 'gold-plated', owner_email: uniqueEmail(), owner_given_name: 'A', owner_family_name: 'B' }).expect(422);
  });

  it('edits, suspends, reactivates and cancels a journal, each audited against it', async () => {
    const j = await createJournal();
    await admin.patch(`/platform/journals/${j.slug}`).send({ name: 'Journal of Renamed Tests', plan: 'standard' }).expect(204);
    await admin.post(`/platform/journals/${j.slug}/suspend`).send({ reason: 'Testing suspension.' }).expect(204);
    let row = await t.db.one<{ status: string; suspended_reason: string; name: string; plan: string }>('SELECT status, suspended_reason, name, plan FROM journals WHERE id = $1', [j.id]);
    expect(row).toEqual({ status: 'suspended', suspended_reason: 'manual', name: 'Journal of Renamed Tests', plan: 'standard' });
    await t.http().get('/public/site').set('x-journal', j.slug).expect(403);
    await admin.post(`/platform/journals/${j.slug}/suspend`).send({ reason: 'Testing suspension.' }).expect(409);
    await admin.post(`/platform/journals/${j.slug}/reactivate`).send({ reason: 'Testing reactivation.' }).expect(204);
    await t.http().get('/public/site').set('x-journal', j.slug).expect(200);
    // Its trial had not run out: back to the trial, not to paying.
    expect((await t.db.one<{ status: string }>('SELECT status FROM journals WHERE id = $1', [j.id]))!.status).toBe('trial');
    await admin.post(`/platform/journals/${j.slug}/cancel`).send({ reason: 'Testing cancellation.' }).expect(204);
    row = await t.db.one('SELECT status, suspended_reason, name, plan FROM journals WHERE id = $1', [j.id]);
    expect(row!.status).toBe('cancelled');
    const { rows } = await t.db.query<{ action: string }>(`SELECT action FROM audit_events WHERE journal_id = $1 AND action LIKE 'platform.%' ORDER BY id`, [j.id]);
    expect(rows.map((r) => r.action)).toEqual([
      'platform.journal_created',
      'platform.journal_updated',
      'platform.journal_suspended',
      'platform.journal_reactivated',
      'platform.journal_cancelled',
    ]);
    const detail = await admin.get(`/platform/journals/${j.slug}`).expect(200);
    expect(detail.body).toMatchObject({ slug: j.slug, status: 'cancelled', owner: { email: j.owner_email } });
    const log = await admin.get(`/platform/audit?journal=${j.slug}`).expect(200);
    expect(log.body.map((e: { action: string }) => e.action)).toContain('platform.journal_cancelled');
  });

  it('sets any status by hand in manual billing mode', async () => {
    const j = await createJournal();
    await admin.put(`/platform/journals/${j.slug}/status`).send({ status: 'active', reason: 'Paid by bank transfer.' }).expect(204);
    expect((await t.db.one<{ status: string }>('SELECT status FROM journals WHERE id = $1', [j.id]))!.status).toBe('active');
    await admin.put(`/platform/journals/${j.slug}/status`).send({ status: 'nonsense', reason: 'Testing.' }).expect(400);
  });

  it('lists journals by status, and reports the dashboard', async () => {
    const j = await createJournal();
    await t.db.query(`UPDATE journals SET trial_ends_at = now() + interval '3 days' WHERE id = $1`, [j.id]);
    const trials = (await admin.get('/platform/journals?status=trial').expect(200)).body as { slug: string; status: string }[];
    expect(trials.every((x) => x.status === 'trial')).toBe(true);
    expect(trials.map((x) => x.slug)).toContain(j.slug);
    const d = (await admin.get('/platform/dashboard').expect(200)).body;
    expect(d.billing_mode).toBe('manual');
    expect(d.by_status.active).toBeGreaterThanOrEqual(1);
    expect(d.trials_ending_this_week.map((x: { slug: string }) => x.slug)).toContain(j.slug);
    // MRR in manual mode: every active journal on a plan, yearly at a twelfth.
    const before = d.mrr_cents as number;
    await admin.put(`/platform/journals/${j.slug}/status`).send({ status: 'active', reason: 'Paid by bank transfer.' }).expect(204);
    await t.db.query(`UPDATE journals SET billing_interval = 'yearly' WHERE id = $1`, [j.id]);
    expect((await admin.get('/platform/dashboard').expect(200)).body.mrr_cents).toBe(before + Math.trunc(49000 / 12));
  });
});

describe('domains', () => {
  it('adds a domain, shows the A record to create, verifies it against the server address, makes it primary', async () => {
    const j = await createJournal();
    const domain = `${slug()}.example.org`;
    await admin.post(`/platform/journals/${j.slug}/domains`).send({ domain: domain.toUpperCase() }).expect(204);
    const listed = (await admin.get(`/platform/journals/${j.slug}/domains`).expect(200)).body;
    expect(listed[1]).toMatchObject({ domain, primary: false, check: null, dns: [{ type: 'A', name: domain, value: '203.0.113.10', purpose: 'routing' }] });
    // The journal now answers on it.
    expect((await t.http().get('/public/journal').set('Host', domain).expect(200)).body.slug).toBe(j.slug);

    await admin.post(`/platform/journals/${j.slug}/domains/${domain}/primary`).expect(422);
    dns.set(domain, ['198.51.100.7']);
    expect((await admin.post(`/platform/journals/${j.slug}/domains/${domain}/verify`).expect(200)).body.check).toMatchObject({ ok: false, resolved: ['198.51.100.7'] });
    dns.set(domain, ['203.0.113.10']);
    expect((await admin.post(`/platform/journals/${j.slug}/domains/${domain}/verify`).expect(200)).body.check.ok).toBe(true);
    await admin.post(`/platform/journals/${j.slug}/domains/${domain}/primary`).expect(204);
    const row = await t.db.one<{ primary_domain: string; extra_domains: string[] }>('SELECT primary_domain, extra_domains FROM journals WHERE id = $1', [j.id]);
    expect(row).toEqual({ primary_domain: domain, extra_domains: [`${j.slug}.platform.test`] });
    await admin.delete(`/platform/journals/${j.slug}/domains/${domain}`).expect(409);
    await admin.delete(`/platform/journals/${j.slug}/domains/${j.slug}.platform.test`).expect(204);
  });

  it('refuses a domain another journal holds, and the platform’s own', async () => {
    const j = await createJournal();
    await admin.post(`/platform/journals/${j.slug}/domains`).send({ domain: 'agriome.org' }).expect(409);
    await admin.post(`/platform/journals/${j.slug}/domains`).send({ domain: 'evil.platform.test' }).expect(422);
    await admin.post(`/platform/journals/${j.slug}/domains`).send({ domain: 'not a domain' }).expect(400);
  });

  it('lets Caddy issue certificates for journals’ domains and the platform’s, nothing else', async () => {
    await t.http().get('/platform/tls/ask?domain=agriome.org').expect(200);
    await t.http().get('/platform/tls/ask?domain=platform.test').expect(200);
    await t.http().get('/platform/tls/ask?domain=random.example').expect(404);
    await t.http().get('/platform/tls/ask').expect(404);
    const j = await createJournal();
    await t.http().get(`/platform/tls/ask?domain=${j.slug}.platform.test`).expect(200);
    await admin.post(`/platform/journals/${j.slug}/cancel`).send({ reason: 'Testing certificates.' }).expect(204);
    await t.http().get(`/platform/tls/ask?domain=${j.slug}.platform.test`).expect(404);
  });
});

describe('/start: a journal owner signs up', () => {
  it('creates the journal in trial and its owner, suggests a short code, and emails a link into /admin', async () => {
    const email = uniqueEmail('start');
    const s = slug();
    const res = await t.http().post('/platform/start').set('Host', 'platform.test').send({ name: 'Journal of Plant Pathology', slug: s, email, given_name: 'Sara', family_name: 'Start', plan: 'starter' }).expect(201);
    expect(res.body.slug).toBe(s);
    expect(res.body.short_code).toMatch(/^JPP\d*$/);
    expect(t.mail.lastLink(email)).toContain('next=%2Fadmin');
    const row = await t.db.one<{ status: string; via: string }>(
      `SELECT j.status, e.payload->>'via' AS via FROM journals j JOIN audit_events e ON e.subject_id = j.id::text AND e.action = 'platform.journal_created' WHERE j.slug = $1`,
      [s],
    );
    expect(row).toEqual({ status: 'trial', via: 'start' });
  });

  it('refuses an email that has an account unless that person is signed in, who then owns it', async () => {
    const existing = await createUser(t.db, { roles: ['author'] });
    const res = await t.http().post('/platform/start').send({ name: 'Journal of Taken Emails', slug: slug(), email: existing.email, given_name: 'A', family_name: 'B', plan: 'starter' }).expect(409);
    expect(res.body.code).toBe('account_exists');
    const agent = await login(t, existing);
    const s = slug();
    await agent.post('/platform/start').send({ name: 'Journal of Signed In Owners', slug: s, email: existing.email, given_name: 'A', family_name: 'B', plan: 'starter' }).expect(201);
    const owner = await t.db.one<{ owner_user_id: string }>('SELECT owner_user_id FROM journals WHERE slug = $1', [s]);
    expect(owner!.owner_user_id).toBe(existing.id);
  });

  it('validates the form: a reserved or malformed slug, an unknown plan', async () => {
    await t.http().post('/platform/start').send({ name: 'Journal X', slug: 'admin', email: uniqueEmail(), given_name: 'A', family_name: 'B', plan: 'starter' }).expect(400);
    await t.http().post('/platform/start').send({ name: 'Journal X', slug: 'Bad Slug', email: uniqueEmail(), given_name: 'A', family_name: 'B', plan: 'starter' }).expect(400);
    await t.http().post('/platform/start').send({ name: 'Journal X', slug: slug(), email: uniqueEmail(), given_name: 'A', family_name: 'B', plan: 'nope' }).expect(422);
  });

  it('lists the plans publicly', async () => {
    const res = await t.http().get('/platform/public/plans').set('Host', 'platform.test').expect(200);
    expect(res.body.billing_mode).toBe('manual');
    expect(res.body.plans.map((p: { code: string }) => p.code)).toEqual(['starter', 'standard', 'society']);
  });
});

describe('a journal owner’s self-service', () => {
  async function owner() {
    const j = await createJournal();
    const user = await createUser(t.db, { roles: ['journal_manager', 'site_admin'], journal: j.slug, mfa: true });
    return { j, agent: await login(t, user) };
  }

  it('shows the plan, the invoices and the setup checklist', async () => {
    const { j, agent } = await owner();
    const billing = (await agent.get('/admin/billing').set('x-journal', j.slug).expect(200)).body;
    expect(billing).toMatchObject({ status: 'trial', plan: 'starter', billing_mode: 'manual', subscribed: false, invoices: [] });
    const setup = (await agent.get('/admin/setup').set('x-journal', j.slug).expect(200)).body;
    expect(setup.items.map((i: { key: string; done: boolean }) => [i.key, i.done])).toEqual([
      ['issn', false],
      ['sections', false],
      ['board', false],
      ['policies', false],
      ['domain', false],
    ]);
  });

  it('changes the plan at once in manual mode, audited', async () => {
    const { j, agent } = await owner();
    await agent.post('/admin/billing/plan').set('x-journal', j.slug).send({ plan: 'society', interval: 'yearly' }).expect(200);
    expect(await t.db.one('SELECT plan, billing_interval FROM journals WHERE id = $1', [j.id])).toEqual({ plan: 'society', billing_interval: 'yearly' });
    expect(await t.db.one(`SELECT 1 AS ok FROM audit_events WHERE journal_id = $1 AND action = 'platform.plan_changed'`, [j.id])).toEqual({ ok: 1 });
  });

  it('adds and verifies the journal’s own domain', async () => {
    const { j, agent } = await owner();
    const domain = `${slug()}.example.net`;
    await agent.post('/admin/domains').set('x-journal', j.slug).send({ domain }).expect(204);
    dns.set(domain, ['203.0.113.10']);
    await agent.post(`/admin/domains/${domain}/verify`).set('x-journal', j.slug).expect(200);
    const setup = (await agent.get('/admin/setup').set('x-journal', j.slug).expect(200)).body;
    expect(setup.items.find((i: { key: string }) => i.key === 'domain').done).toBe(true);
    const actor = await t.db.one<{ actor_role: string }>(`SELECT actor_role FROM audit_events WHERE journal_id = $1 AND action = 'platform.domain_added'`, [j.id]);
    expect(actor!.actor_role).toBe('journal_manager');
  });

  it('is not another journal’s to see', async () => {
    const { agent } = await owner();
    await agent.get('/admin/billing').expect(403); // JBI: no role there
  });
});

describe('plan limits', () => {
  it('caps the people a journal on a small plan may have', async () => {
    const code = `tiny-${randomBytes(2).toString('hex')}`;
    await t.db.query(`INSERT INTO plans (code, name, monthly_price, yearly_price, max_users, max_articles_per_year) VALUES ($1, 'Tiny', 0, 0, 2, 1)`, [code]);
    const j = await createJournal({ plan: code }); // the owner: one person
    await t.db.query(`UPDATE journal_settings SET value = 'true' WHERE journal_id = $1 AND key = 'submissions_open'`, [j.id]);
    const first = await createUser(t.db, { roles: [] });
    const owner = await createUser(t.db, { roles: ['journal_manager'], journal: j.slug, mfa: true }); // two people now
    const agent = await login(t, owner);
    const res = await agent
      .post(`/admin/users`)
      .set('x-journal', j.slug)
      .send({ email: first.email, given_name: 'A', family_name: 'B', affiliation: 'X', country: 'PK', orcid: first.orcid, roles: [{ role: 'reviewer', section_id: null }], justification: 'Testing the plan limit.' })
      .expect(409);
    expect(res.body.code).toBe('plan_limit');
  });

  it('caps the articles a journal on a small plan may publish in a year', async () => {
    const code = `onearticle-${randomBytes(2).toString('hex')}`;
    await t.db.query(`INSERT INTO plans (code, name, monthly_price, yearly_price, max_articles_per_year) VALUES ($1, 'One a year', 0, 0, 1)`, [code]);
    const publication = t.app.get(PublicationService);
    const published = await createArticle(t.db);
    const pending = await createArticle(t.db, { published: false });
    await t.db.query('UPDATE journals SET plan = $2 WHERE id = $1', [t.jbi, code]);
    try {
      // JBI has published far more than one article this year in the suite.
      await t.db.tx(async (q) => {
        await expect(publication.assertPlanAllowsPublication(t.jbi, pending.id, q)).rejects.toMatchObject({ response: { code: 'plan_limit' } });
        // An article already published is not counted twice.
        await publication.assertPlanAllowsPublication(t.jbi, published.id, q);
      });
    } finally {
      await t.db.query('UPDATE journals SET plan = NULL WHERE id = $1', [t.jbi]);
    }
  });
});

describe('jobs, per journal', () => {
  it('run for open journals only: a suspended journal’s work pauses', async () => {
    const j = await createJournal();
    await admin.post(`/platform/journals/${j.slug}/suspend`).send({ reason: 'Testing the jobs.' }).expect(204);
    const ids = await (t.app.get(RemindersService) as unknown as { journals: { openJournalIds(): Promise<string[]> } }).journals.openJournalIds();
    expect(ids).toContain(t.jbi);
    expect(ids).not.toContain(j.id);
  });
});
