import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  checkoutSchema,
  createJournalSchema,
  domainInputSchema,
  domainSchema,
  journalActionSchema,
  ROLE_ADMIN_ROLES,
  setJournalStatusSchema,
  startJournalSchema,
  suggestShortCode,
  updateJournalSchema,
} from '@jbi/shared';
import type { z } from 'zod';
import type { AuthContext, PlatformAuthContext } from '../auth/auth-context';
import { Auth, PlatformAuth, Public, Roles } from '../auth/decorators';
import { RateLimit } from '../common/rate-limit';
import { requestMeta, type ApiRequest } from '../common/request';
import { ZodPipe } from '../common/zod.pipe';
import { Database } from '../db/database';
import { AllowSuspended, CurrentJournal, PlatformRoute, type Journal } from '../tenancy/tenancy';
import { BillingService } from './billing.service';
import { PlatformService, type Actor } from './platform.service';
import { ProvisionService } from './provision.service';

const domainParam = new ZodPipe(domainSchema);

// /platform: the platform owner's portal (Phase 9). platform_admin only,
// with MFA like every staff role; answers on any host, journal or none.
@Controller('platform')
@PlatformRoute()
@Roles('platform_admin')
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly provision: ProvisionService,
    private readonly billing: BillingService,
  ) {}

  private actor(auth: PlatformAuthContext): Actor {
    return { userId: auth.user.id, meta: auth.meta, role: 'platform_admin' };
  }

  @Get('dashboard')
  dashboard() {
    return this.platform.dashboard();
  }

  @Get('plans')
  plans() {
    return this.billing.plans();
  }

  @Get('journals')
  list(@Query('status') status?: string) {
    return this.platform.list(status);
  }

  // Creates the journal in trial and invites its owner.
  @Post('journals')
  async create(@PlatformAuth() auth: PlatformAuthContext, @Body(new ZodPipe(createJournalSchema)) body: z.output<typeof createJournalSchema>) {
    const { journal, newAccount } = await this.provision.create(
      {
        name: body.name,
        slug: body.slug,
        short_code: body.short_code,
        plan: body.plan,
        owner: { email: body.owner_email, given_name: body.owner_given_name, family_name: body.owner_family_name },
      },
      { userId: auth.user.id, meta: auth.meta, via: 'platform' },
    );
    return { slug: journal.slug, id: journal.id, primary_domain: journal.primary_domain, owner_invited: true, new_account: newAccount };
  }

  @Get('journals/:slug')
  get(@Param('slug') slug: string) {
    return this.platform.get(slug);
  }

  @Patch('journals/:slug')
  @HttpCode(204)
  update(
    @PlatformAuth() auth: PlatformAuthContext,
    @Param('slug') slug: string,
    @Body(new ZodPipe(updateJournalSchema)) body: z.output<typeof updateJournalSchema>,
  ) {
    return this.platform.update(slug, body, this.actor(auth));
  }

  @Post('journals/:slug/suspend')
  @HttpCode(204)
  suspend(@PlatformAuth() auth: PlatformAuthContext, @Param('slug') slug: string, @Body(new ZodPipe(journalActionSchema)) body: z.output<typeof journalActionSchema>) {
    return this.platform.changeStatus(slug, 'suspended', body.reason, this.actor(auth));
  }

  @Post('journals/:slug/reactivate')
  @HttpCode(204)
  reactivate(@PlatformAuth() auth: PlatformAuthContext, @Param('slug') slug: string, @Body(new ZodPipe(journalActionSchema)) body: z.output<typeof journalActionSchema>) {
    return this.platform.changeStatus(slug, 'active', body.reason, this.actor(auth), { reactivate: true });
  }

  @Post('journals/:slug/cancel')
  @HttpCode(204)
  cancel(@PlatformAuth() auth: PlatformAuthContext, @Param('slug') slug: string, @Body(new ZodPipe(journalActionSchema)) body: z.output<typeof journalActionSchema>) {
    return this.platform.changeStatus(slug, 'cancelled', body.reason, this.actor(auth));
  }

  // Manual billing mode: any status, by hand.
  @Put('journals/:slug/status')
  @HttpCode(204)
  setStatus(@PlatformAuth() auth: PlatformAuthContext, @Param('slug') slug: string, @Body(new ZodPipe(setJournalStatusSchema)) body: z.output<typeof setJournalStatusSchema>) {
    return this.platform.changeStatus(slug, body.status, body.reason, this.actor(auth), { manualOnly: true });
  }

  @Get('journals/:slug/domains')
  async domains(@Param('slug') slug: string) {
    const j = await this.platform.bySlug(slug);
    const domains = await this.platform.domains(j);
    return domains.map((d) => ({ ...d, dns: this.platform.dnsInstructions(d.domain) }));
  }

  @Post('journals/:slug/domains')
  @HttpCode(204)
  async addDomain(@PlatformAuth() auth: PlatformAuthContext, @Param('slug') slug: string, @Body(new ZodPipe(domainInputSchema)) body: z.output<typeof domainInputSchema>) {
    await this.platform.addDomain(await this.platform.bySlug(slug), body.domain, this.actor(auth));
  }

  @Delete('journals/:slug/domains/:domain')
  @HttpCode(204)
  async removeDomain(@PlatformAuth() auth: PlatformAuthContext, @Param('slug') slug: string, @Param('domain', domainParam) domain: string) {
    await this.platform.removeDomain(await this.platform.bySlug(slug), domain, this.actor(auth));
  }

  @Post('journals/:slug/domains/:domain/verify')
  @HttpCode(200)
  async verifyDomain(@PlatformAuth() auth: PlatformAuthContext, @Param('slug') slug: string, @Param('domain', domainParam) domain: string) {
    return this.platform.verifyDomain(await this.platform.bySlug(slug), domain, this.actor(auth));
  }

  @Post('journals/:slug/domains/:domain/primary')
  @HttpCode(204)
  async makePrimary(@PlatformAuth() auth: PlatformAuthContext, @Param('slug') slug: string, @Param('domain', domainParam) domain: string) {
    await this.platform.makePrimary(await this.platform.bySlug(slug), domain, this.actor(auth));
  }

  @Get('audit')
  audit(@Query('journal') journal?: string, @Query('page') page?: string) {
    return this.platform.auditLog(journal || undefined, Math.max(1, Number(page) || 1));
  }
}

// The platform's public routes: what /start and the plans page show, the
// sign-up itself, Caddy's certificate question and Stripe's webhook.
@Controller('platform')
@PlatformRoute()
@Public()
export class PlatformPublicController {
  constructor(
    private readonly platform: PlatformService,
    private readonly provision: ProvisionService,
    private readonly billing: BillingService,
    private readonly db: Database,
  ) {}

  @Get('public/plans')
  async plans() {
    return { plans: await this.billing.plans(), billing_mode: this.billing.mode() };
  }

  // A journal owner signs up (/start): the journal in trial, the owner's
  // account, and a link into its /admin by email. A signed-in visitor owns
  // the new journal; an email that already has an account must sign in
  // first, so nobody is made the owner of a journal they did not ask for.
  @Post('start')
  @RateLimit('signup')
  async start(@Req() req: ApiRequest, @Body(new ZodPipe(startJournalSchema)) body: z.output<typeof startJournalSchema>) {
    const signedIn = req.auth?.user;
    if (!signedIn && (await this.db.one('SELECT 1 FROM users WHERE email = $1', [body.email]))) {
      throw new ConflictException({ code: 'account_exists', message: 'An account with this email exists. Sign in first, then create the journal.' });
    }
    const code = body.short_code ?? (await this.freeCode(suggestShortCode(body.name)));
    const { journal } = await this.provision.create(
      {
        name: body.name,
        slug: body.slug,
        short_code: code,
        plan: body.plan,
        owner: signedIn ? { userId: signedIn.id } : { email: body.email, given_name: body.given_name, family_name: body.family_name },
      },
      { userId: signedIn?.id ?? null, meta: requestMeta(req), via: 'start' },
    );
    return { slug: journal.slug, short_code: journal.short_code, primary_domain: journal.primary_domain, trial_ends_at: journal.trial_ends_at };
  }

  // The suggested short code, or the same with a number after it.
  private async freeCode(base: string): Promise<string> {
    for (let i = 0; i < 50; i++) {
      const code = i === 0 ? base : `${base.slice(0, 8)}${i + 1}`;
      if (!(await this.db.one('SELECT 1 FROM journals WHERE short_code = $1', [code]))) return code;
    }
    throw new ConflictException('Choose a short code for the journal');
  }

  // Caddy's on_demand_tls "ask": 200 lets it obtain a certificate for the
  // domain, anything else refuses.
  @Get('tls/ask')
  async ask(@Query('domain') domain?: string) {
    if (!domain || !(await this.platform.tlsAllowed(domain))) throw new NotFoundException();
    return { ok: true };
  }

  @Post('billing/webhook')
  @HttpCode(200)
  webhook(@Req() req: ApiRequest & { rawBody?: Buffer }, @Headers('stripe-signature') signature?: string) {
    return this.billing.webhook(req.rawBody, signature);
  }
}

// A journal's own admins (its owner holds both admin roles): its plan and
// invoices, its domains, and the setup checklist. Reachable while the
// journal is suspended — that is when its owner needs to pay.
@Controller('admin')
@Roles(...ROLE_ADMIN_ROLES)
@AllowSuspended()
export class JournalOwnerController {
  constructor(
    private readonly platform: PlatformService,
    private readonly billing: BillingService,
  ) {}

  private actor(auth: AuthContext): Actor {
    return { userId: auth.user.id, meta: auth.meta, role: 'journal_manager' };
  }

  @Get('setup')
  setup(@Auth() auth: AuthContext) {
    return this.platform.checklist(auth.journalId);
  }

  @Get('billing')
  async billingView(@CurrentJournal() journal: Journal) {
    return {
      status: journal.status,
      plan: journal.plan,
      billing_interval: journal.billing_interval,
      trial_ends_at: journal.trial_ends_at,
      suspended_reason: journal.suspended_reason,
      payment_failed_at: journal.payment_failed_at,
      subscribed: journal.stripe_subscription_id !== null,
      billing_mode: this.billing.mode(),
      plans: await this.billing.plans(),
      invoices: await this.billing.invoices(journal.id),
    };
  }

  // Stripe: a Checkout link (or a plan change on the subscription). Manual:
  // the plan changes at once, and the platform admin invoices it.
  @Post('billing/plan')
  @HttpCode(200)
  async changePlan(@Auth() auth: AuthContext, @CurrentJournal() journal: Journal, @Body(new ZodPipe(checkoutSchema)) body: z.output<typeof checkoutSchema>) {
    if (this.billing.mode() === 'manual') {
      await this.billing.changePlanManually(journal, body.plan, body.interval, this.actor(auth));
      return { url: null, changed: true };
    }
    return this.billing.checkout(journal, body.plan, body.interval, this.actor(auth));
  }

  @Get('domains')
  async domains(@CurrentJournal() journal: Journal) {
    return (await this.platform.domains(journal)).map((d) => ({ ...d, dns: this.platform.dnsInstructions(d.domain) }));
  }

  @Post('domains')
  @HttpCode(204)
  addDomain(@Auth() auth: AuthContext, @CurrentJournal() journal: Journal, @Body(new ZodPipe(domainInputSchema)) body: z.output<typeof domainInputSchema>) {
    return this.platform.addDomain(journal, body.domain, this.actor(auth));
  }

  @Delete('domains/:domain')
  @HttpCode(204)
  removeDomain(@Auth() auth: AuthContext, @CurrentJournal() journal: Journal, @Param('domain', domainParam) domain: string) {
    return this.platform.removeDomain(journal, domain, this.actor(auth));
  }

  @Post('domains/:domain/verify')
  @HttpCode(200)
  verifyDomain(@Auth() auth: AuthContext, @CurrentJournal() journal: Journal, @Param('domain', domainParam) domain: string) {
    return this.platform.verifyDomain(journal, domain, this.actor(auth));
  }

  @Post('domains/:domain/primary')
  @HttpCode(204)
  makePrimary(@Auth() auth: AuthContext, @CurrentJournal() journal: Journal, @Param('domain', domainParam) domain: string) {
    return this.platform.makePrimary(journal, domain, this.actor(auth));
  }
}
