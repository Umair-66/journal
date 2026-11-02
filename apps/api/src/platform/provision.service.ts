import { ConflictException, Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { TRIAL_DAYS, type ApiEnv } from '@jbi/shared';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import type { RequestMeta } from '../common/request';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { JOURNAL_COLUMNS, JournalsService, type Journal } from '../tenancy/tenancy';

// The settings a new journal starts with (Phase 9). Compliance identifiers
// are the placeholders CLAUDE.md requires until the real values exist; the
// thresholds and minimums are the platform's defaults, which each journal's
// admins may make stricter. Submissions stay closed until the journal opens
// them, and review is double-anonymous until the journal chooses otherwise.
export const NEW_JOURNAL_SETTINGS: Record<string, unknown> = {
  submissions_open: false,
  show_fees_page: true,
  site_notice: '',
  publication_frequency: '[Publication frequency — to be confirmed]', // preflight-allow: placeholder
  publishing_model: 'tbc',
  fees_status: 'tbc',
  review_model: 'double_blind',
  issn_online: '0000-0000', // preflight-allow: placeholder until the ISSN Centre assigns one
  issn_print: '0000-0000', // preflight-allow: placeholder until the ISSN Centre assigns one
  publisher_name: '[Publisher name]', // preflight-allow: placeholder until the journal states it
  publisher_street: '[Street address]', // preflight-allow: placeholder until the journal states it
  publisher_city: '[City]', // preflight-allow: placeholder
  publisher_country: '[Country]', // preflight-allow: placeholder
  contact_email: '[Contact email]', // preflight-allow: placeholder
  funding_source: '[Funding source — to be stated by the journal]', // preflight-allow: placeholder
  similarity_total_max: 19,
  similarity_source_max: 5,
  required_reports: 2,
  invitation_response_days: 7,
  review_period_days: 21,
  in_house_cap_percent: 10,
  issue_min_research_articles: 5,
  doaj_accepted: 0,
};

// Every public page JBI has, under the same address, starts as a draft the
// journal writes itself: JBI's own text names JBI, so none of it is copied.
// The draft marker keeps the self-audit page red until each is written.
export const PAGE_PLACEHOLDER =
  '[DRAFT — needs EiC approval]\n\nThis page has not been written yet. The journal’s editors will publish it here.';

// The journal whose article types and review form a new journal starts from.
const TEMPLATE_JOURNAL = 'jbi';

// The welcome link is good for a week: a new journal's owner may not act at once.
const OWNER_LINK_HOURS = 7 * 24;

export interface NewJournal {
  name: string;
  slug: string;
  short_code: string;
  plan: string;
  owner: { userId: string } | { email: string; given_name: string; family_name: string };
}

@Injectable()
export class ProvisionService {
  constructor(
    private readonly db: Database,
    private readonly journals: JournalsService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly notify: NotifyService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  // Creates the journal in trial, its owner's account (or uses theirs), its
  // starting configuration, and emails the owner a link into the journal's
  // /admin. `actor`: the platform admin, or null when an owner signs up.
  async create(
    input: NewJournal,
    actor: { userId: string | null; meta?: RequestMeta; via: 'platform' | 'start' },
  ): Promise<{ journal: Journal; ownerId: string; newAccount: boolean }> {
    const result = await this.db.tx(async (q) => {
      const plan = await this.db.one('SELECT 1 FROM plans WHERE code = $1 AND active', [input.plan], q);
      if (!plan) throw new UnprocessableEntityException('No such plan');
      if (await this.db.one('SELECT 1 FROM journals WHERE slug = $1', [input.slug], q)) {
        throw new ConflictException({ code: 'slug_taken', message: 'That address is taken; choose another' });
      }
      if (await this.db.one('SELECT 1 FROM journals WHERE short_code = $1', [input.short_code], q)) {
        throw new ConflictException({ code: 'code_taken', message: 'That short code is used by another journal; choose another' });
      }
      const domain = `${input.slug}.${this.env.PLATFORM_DOMAIN}`;
      const { rows } = await q.query<Journal>(
        `INSERT INTO journals (slug, name, short_code, primary_domain, status, plan, trial_ends_at)
         VALUES ($1, $2, $3, $4, 'trial', $5, now() + make_interval(days => $6))
         RETURNING ${JOURNAL_COLUMNS}`,
        [input.slug, input.name, input.short_code, domain, input.plan, TRIAL_DAYS],
      );
      const journal = rows[0]!;

      const { ownerId, newAccount } = await this.owner(input.owner, q);
      await q.query('UPDATE journals SET owner_user_id = $2 WHERE id = $1', [journal.id, ownerId]);
      for (const role of ['journal_manager', 'site_admin']) {
        await q.query('INSERT INTO user_roles (journal_id, user_id, role, granted_by) VALUES ($1, $2, $3, $4)', [
          journal.id,
          ownerId,
          role,
          actor.userId,
        ]);
      }
      await this.defaults(journal.id, q);
      await this.audit.record(
        {
          journalId: journal.id,
          actorId: actor.userId,
          actorRole: actor.via === 'platform' ? 'platform_admin' : null,
          action: 'platform.journal_created',
          subjectType: 'journal',
          subjectId: journal.id,
          payload: { slug: input.slug, name: input.name, short_code: input.short_code, plan: input.plan, owner_id: ownerId, new_account: newAccount, via: actor.via },
          meta: actor.meta,
        },
        q,
      );
      return { journal: { ...journal, owner_user_id: ownerId }, ownerId, newAccount };
    });
    await this.welcome(result.journal, result.ownerId, result.newAccount);
    return result;
  }

  private async owner(owner: NewJournal['owner'], q: Queryable): Promise<{ ownerId: string; newAccount: boolean }> {
    if ('userId' in owner) return { ownerId: owner.userId, newAccount: false };
    const existing = await this.db.one<{ id: string }>('SELECT id FROM users WHERE email = $1', [owner.email], q);
    if (existing) return { ownerId: existing.id, newAccount: false };
    const { rows } = await q.query<{ id: string }>(
      'INSERT INTO users (email, given_name, family_name) VALUES ($1, $2, $3) RETURNING id',
      [owner.email, owner.given_name, owner.family_name],
    );
    return { ownerId: rows[0]!.id, newAccount: true };
  }

  // The new journal's starting configuration.
  private async defaults(journalId: string, q: Queryable): Promise<void> {
    for (const [key, value] of Object.entries(NEW_JOURNAL_SETTINGS)) {
      await q.query('INSERT INTO journal_settings (journal_id, key, value) VALUES ($1, $2, $3)', [journalId, key, JSON.stringify(value)]);
    }
    const template = (await this.journals.bySlug(TEMPLATE_JOURNAL, q))?.id ?? null;
    await q.query(
      `INSERT INTO article_type_settings (journal_id, article_type, label, min_words, max_words, abstract_words, notes, sort_order)
       SELECT $1, article_type, label, min_words, max_words, abstract_words, notes, sort_order
         FROM article_type_settings WHERE journal_id = $2`,
      [journalId, template],
    );
    await q.query(
      `INSERT INTO review_form_settings (journal_id, field, label, help_text, sort_order)
       SELECT $1, field, label, help_text, sort_order FROM review_form_settings WHERE journal_id = $2`,
      [journalId, template],
    );
    await q.query(
      `INSERT INTO site_pages (journal_id, slug, kind, title, body_markdown, sort_order)
       SELECT $1, slug, kind, title, $3, sort_order FROM site_pages WHERE journal_id = $2`,
      [journalId, template, PAGE_PLACEHOLDER],
    );
  }

  // A new account gets a link to choose a password; an existing one, a link
  // to sign in. Either lands in the journal's /admin.
  private async welcome(journal: Journal, ownerId: string, newAccount: boolean): Promise<void> {
    const link = newAccount
      ? `${await this.auth.passwordLink(journal.id, ownerId, OWNER_LINK_HOURS)}&next=${encodeURIComponent('/admin')}`
      : this.journals.link(journal, `/login?next=${encodeURIComponent('/admin')}`);
    await this.notify.user(journal.id, ownerId, 'journal_welcome', () => ({
      link,
      trial_days: TRIAL_DAYS,
      admin: this.journals.link(journal, '/admin'),
    }));
  }
}
