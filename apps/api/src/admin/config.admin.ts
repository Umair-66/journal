import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  ARTICLE_TYPES,
  articleTypeConfigSchema,
  EDITABLE_SETTINGS,
  issnValid,
  justified,
  pageConfigSchema,
  pageCreateSchema,
  reviewFormFieldSchema,
  ROLE_ADMIN_ROLES,
  sectionConfigSchema,
  settingValueSchema,
  templateConfigSchema,
  type ArticleType,
} from '@jbi/shared';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { Database, type Queryable } from '../db/database';
import { TemplateService } from '../mail/template.service';
import { isTemplateKey, JOURNAL_VARIABLES, TEMPLATES } from '../mail/templates';
import { SettingsService } from '../settings/settings.service';
import { JournalsService } from '../tenancy/tenancy';
import { AdminAudit } from './admin-audit';

// Builds "SET a = $2, b = $3" from the defined fields of a patch.
function setClause(fields: Record<string, unknown>, offset = 1): { sql: string; values: unknown[] } {
  const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
  if (entries.length === 0) throw new BadRequestException('Nothing to change');
  return {
    sql: entries.map(([k], i) => `${k} = $${i + offset + 1}`).join(', '),
    values: entries.map(([, v]) => v),
  };
}

@Injectable()
export class AdminConfigService {
  constructor(
    private readonly db: Database,
    private readonly log: AdminAudit,
    private readonly settings: SettingsService,
    private readonly templates: TemplateService,
    private readonly journals: JournalsService,
  ) {}

  private async audited(
    auth: AuthContext,
    action: string,
    subjectId: string,
    justification: string,
    payload: Record<string, unknown>,
    fn: (q: Queryable) => Promise<void>,
  ) {
    await this.db.tx(async (q) => {
      await fn(q);
      await this.log.record(auth, { action, subjectType: 'config', subjectId, justification, payload }, q);
    });
  }

  // ------------------------------------------------------- sections

  async createSection(auth: AuthContext, body: z.output<typeof sectionConfigSchema>) {
    const { justification, ...f } = body;
    if (!f.slug || !f.title || !f.abbreviation || !f.scope) throw new BadRequestException('slug, title, abbreviation and scope are required');
    await this.audited(auth, 'admin.section_created', `section:${f.slug}`, justification, f, async (q) => {
      const clash = await this.db.one('SELECT 1 FROM sections WHERE slug = $1 AND journal_id = $2', [f.slug, auth.journalId], q);
      if (clash) throw new ConflictException('A section with that slug exists');
      await q.query(
        `INSERT INTO sections (journal_id, slug, title, abbreviation, scope, accepts_submissions, sort_order)
         VALUES ($7, $1, $2, $3, $4, coalesce($5, true), coalesce($6, 100))`,
        [f.slug, f.title, f.abbreviation, f.scope, f.accepts_submissions ?? null, f.sort_order ?? null, auth.journalId],
      );
    });
  }

  async updateSection(auth: AuthContext, id: number, body: z.output<typeof sectionConfigSchema>) {
    const { justification, ...f } = body;
    const before = await this.db.one('SELECT * FROM sections WHERE id = $1 AND journal_id = $2', [id, auth.journalId]);
    if (!before) throw new NotFoundException('No such section');
    const set = setClause(f, 2);
    await this.audited(auth, 'admin.section_updated', `section:${id}`, justification, { before, changes: f }, async (q) => {
      await q.query(`UPDATE sections SET ${set.sql} WHERE id = $1 AND journal_id = $2`, [id, auth.journalId, ...set.values]);
    });
  }

  // ---------------------------------------------------- article types

  async updateArticleType(auth: AuthContext, type: string, body: z.output<typeof articleTypeConfigSchema>) {
    if (!(ARTICLE_TYPES as readonly string[]).includes(type)) throw new NotFoundException('No such article type');
    const { justification, ...f } = body;
    const before = await this.db.one('SELECT * FROM article_type_settings WHERE article_type = $1 AND journal_id = $2', [type, auth.journalId]);
    const set = setClause({ ...f, updated_at: new Date(), updated_by: auth.user.id }, 2);
    await this.audited(auth, 'admin.article_type_updated', `article_type:${type}`, justification, { before, changes: f }, async (q) => {
      await q.query(`UPDATE article_type_settings SET ${set.sql} WHERE article_type = $1 AND journal_id = $2`, [
        type as ArticleType,
        auth.journalId,
        ...set.values,
      ]);
    });
  }

  // ------------------------------------------------------ review form

  async updateReviewField(auth: AuthContext, field: string, body: z.output<typeof reviewFormFieldSchema>) {
    const before = await this.db.one('SELECT * FROM review_form_settings WHERE field = $1 AND journal_id = $2', [field, auth.journalId]);
    if (!before) throw new NotFoundException('No such review form field');
    const { justification, ...f } = body;
    const set = setClause({ ...f, updated_at: new Date(), updated_by: auth.user.id }, 2);
    await this.audited(auth, 'admin.review_form_updated', `review_form:${field}`, justification, { before, changes: f }, async (q) => {
      await q.query(`UPDATE review_form_settings SET ${set.sql} WHERE field = $1 AND journal_id = $2`, [field, auth.journalId, ...set.values]);
    });
  }

  // --------------------------------------------------------- settings

  async listSettings(journalId: string) {
    const values = await this.settings.all(journalId);
    return Object.entries(EDITABLE_SETTINGS).map(([key, def]) => ({ key, ...def, value: values[key] ?? null }));
  }

  // Validated per key. [REQUIRED] values (two reports, five research
  // articles, 10% in-house) may be made stricter, never laxer.
  async updateSetting(auth: AuthContext, key: string, body: z.output<typeof settingValueSchema>) {
    const def = EDITABLE_SETTINGS[key];
    if (!def) throw new NotFoundException('No such setting');
    let value: string | number | boolean = body.value;
    if (def.kind === 'flag') {
      if (typeof body.value !== 'boolean') throw new BadRequestException('Must be true or false');
    } else if (def.kind === 'choice') {
      if (!def.options?.includes(String(body.value))) throw new BadRequestException(`Must be one of: ${def.options?.join(', ')}`);
    } else if (typeof body.value === 'boolean') {
      throw new BadRequestException('Must not be true or false');
    } else if (def.kind === 'number') {
      value = Number(body.value);
      if (!Number.isFinite(value)) throw new BadRequestException('Must be a number');
      if ((def.min !== undefined && value < def.min) || (def.max !== undefined && value > def.max)) {
        throw new BadRequestException(`Must be between ${def.min} and ${def.max}`);
      }
    } else {
      value = String(body.value).trim();
      if ((value.length === 0 && !def.allowEmpty) || value.length > 500) {
        throw new BadRequestException(def.allowEmpty ? 'At most 500 characters' : 'Must be 1–500 characters');
      }
      if (def.kind === 'issn' && !issnValid(value)) throw new BadRequestException('Not a valid ISSN (check the final character)');
      if (def.kind === 'doi_prefix' && value !== '' && !/^10\.\d{4,9}$/.test(value)) {
        throw new BadRequestException('A Crossref prefix looks like 10.12345');
      }
      if (def.kind === 'mail_from' && value !== '') {
        // Mail may only claim a domain the journal holds, or the platform's:
        // anything else would fail SPF and DKIM, and could impersonate.
        const journal = await this.journals.byId(auth.journalId);
        const domain = /^[^\s@<>"]+@([^\s@<>"]+\.[^\s@<>"]+)$/.exec(value)?.[1]?.toLowerCase();
        const own = [journal.primary_domain, ...journal.extra_domains];
        if (!domain || !(own.includes(domain) || domain === this.journals.platformDomain())) {
          throw new BadRequestException(`The sender must be an address at ${[...own, this.journals.platformDomain()].join(', ')}`);
        }
      }
    }
    const before = await this.settings.get(auth.journalId, key, null);
    await this.audited(auth, 'admin.setting_updated', `setting:${key}`, body.justification, { before, after: value }, async (q) => {
      await q.query(
        `INSERT INTO journal_settings (journal_id, key, value, updated_at, updated_by) VALUES ($4, $1, $2, now(), $3)
         ON CONFLICT (journal_id, key) DO UPDATE SET value = $2, updated_at = now(), updated_by = $3`,
        [key, JSON.stringify(value), auth.user.id, auth.journalId],
      );
    });
  }

  // -------------------------------------------------------- templates

  async updateTemplate(auth: AuthContext, key: string, body: z.output<typeof templateConfigSchema>) {
    if (!isTemplateKey(key)) throw new NotFoundException('No such template');
    const unknown = [...`${body.subject} ${body.body}`.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)]
      .map((m) => m[1]!)
      .filter((v) => !(TEMPLATES[key].variables as string[]).includes(v) && !(JOURNAL_VARIABLES as readonly string[]).includes(v));
    if (unknown.length > 0) throw new BadRequestException(`Unknown placeholders: ${[...new Set(unknown)].join(', ')}`);
    if (TEMPLATES[key].kind === 'email' && body.subject.trim().length === 0) throw new BadRequestException('An email needs a subject');
    const before = await this.templates.source(auth.journalId, key);
    await this.audited(auth, 'admin.template_updated', `template:${key}`, body.justification, { before, after: { subject: body.subject, body: body.body } }, async (q) => {
      await q.query(
        `INSERT INTO email_templates (journal_id, key, subject, body, updated_at, updated_by) VALUES ($5, $1, $2, $3, now(), $4)
         ON CONFLICT (journal_id, key) DO UPDATE SET subject = $2, body = $3, updated_at = now(), updated_by = $4`,
        [key, body.subject, body.body, auth.user.id, auth.journalId],
      );
    });
  }

  async resetTemplate(auth: AuthContext, key: string, justification: string) {
    if (!isTemplateKey(key)) throw new NotFoundException('No such template');
    const before = await this.templates.source(auth.journalId, key);
    await this.audited(auth, 'admin.template_reset', `template:${key}`, justification, { before }, async (q) => {
      await q.query('DELETE FROM email_templates WHERE key = $1 AND journal_id = $2', [key, auth.journalId]);
    });
  }

  // ------------------------------------------------------------ pages

  async createPage(auth: AuthContext, body: z.output<typeof pageCreateSchema>) {
    const { justification, ...p } = body;
    await this.audited(auth, 'admin.page_created', `page:${p.slug}`, justification, { title: p.title, kind: p.kind }, async (q) => {
      const clash = await this.db.one('SELECT 1 FROM site_pages WHERE slug = $1 AND journal_id = $2', [p.slug, auth.journalId], q);
      if (clash) throw new ConflictException('A page with that slug exists');
      await q.query(
        `INSERT INTO site_pages (journal_id, slug, kind, title, body_markdown, sort_order, updated_by)
         VALUES ($7, $1, $2, $3, $4, coalesce($5, 100), $6)`,
        [p.slug, p.kind, p.title, p.body_markdown, p.sort_order ?? null, auth.user.id, auth.journalId],
      );
    });
  }

  async updatePage(auth: AuthContext, slug: string, body: z.output<typeof pageConfigSchema>) {
    const before = await this.db.one<{ title: string; body_markdown: string }>(
      'SELECT title, body_markdown FROM site_pages WHERE slug = $1 AND journal_id = $2',
      [slug, auth.journalId],
    );
    if (!before) throw new NotFoundException('No such page');
    const { justification, ...p } = body;
    await this.audited(auth, 'admin.page_updated', `page:${slug}`, justification, { before, after: { title: p.title, body_markdown: p.body_markdown } }, async (q) => {
      await q.query(
        `UPDATE site_pages SET title = $2, body_markdown = $3, kind = coalesce($4, kind), sort_order = coalesce($5, sort_order),
                updated_at = now(), updated_by = $6 WHERE slug = $1 AND journal_id = $7`,
        [slug, p.title, p.body_markdown, p.kind ?? null, p.sort_order ?? null, auth.user.id, auth.journalId],
      );
    });
  }
}

@Controller('admin/config')
@Roles(...ROLE_ADMIN_ROLES)
export class AdminConfigController {
  constructor(
    private readonly config: AdminConfigService,
    private readonly db: Database,
    private readonly templates: TemplateService,
  ) {}

  @Get()
  async overview(@Auth() auth: AuthContext) {
    const j = [auth.journalId];
    const [sections, articleTypes, reviewForm, settings, templates, pages] = await Promise.all([
      this.db.query('SELECT * FROM sections WHERE journal_id = $1 ORDER BY sort_order, id', j),
      this.db.query('SELECT * FROM article_type_settings WHERE journal_id = $1 ORDER BY sort_order', j),
      this.db.query('SELECT field, label, help_text, sort_order FROM review_form_settings WHERE journal_id = $1 ORDER BY sort_order', j),
      this.config.listSettings(auth.journalId),
      this.templates.list(auth.journalId),
      this.db.query('SELECT slug, kind, title, body_markdown, sort_order, updated_at FROM site_pages WHERE journal_id = $1 ORDER BY kind, sort_order', j),
    ]);
    return {
      sections: sections.rows,
      article_types: articleTypes.rows,
      review_form: reviewForm.rows,
      settings,
      templates,
      pages: pages.rows,
    };
  }

  @Post('sections')
  @HttpCode(204)
  createSection(@Auth() auth: AuthContext, @Body(new ZodPipe(sectionConfigSchema)) body: z.output<typeof sectionConfigSchema>) {
    return this.config.createSection(auth, body);
  }

  @Patch('sections/:id')
  @HttpCode(204)
  updateSection(@Auth() auth: AuthContext, @Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(sectionConfigSchema)) body: z.output<typeof sectionConfigSchema>) {
    return this.config.updateSection(auth, id, body);
  }

  @Patch('article-types/:type')
  @HttpCode(204)
  updateArticleType(@Auth() auth: AuthContext, @Param('type') type: string, @Body(new ZodPipe(articleTypeConfigSchema)) body: z.output<typeof articleTypeConfigSchema>) {
    return this.config.updateArticleType(auth, type, body);
  }

  @Patch('review-form/:field')
  @HttpCode(204)
  updateReviewField(@Auth() auth: AuthContext, @Param('field') field: string, @Body(new ZodPipe(reviewFormFieldSchema)) body: z.output<typeof reviewFormFieldSchema>) {
    return this.config.updateReviewField(auth, field, body);
  }

  @Put('settings/:key')
  @HttpCode(204)
  updateSetting(@Auth() auth: AuthContext, @Param('key') key: string, @Body(new ZodPipe(settingValueSchema)) body: z.output<typeof settingValueSchema>) {
    return this.config.updateSetting(auth, key, body);
  }

  @Put('templates/:key')
  @HttpCode(204)
  updateTemplate(@Auth() auth: AuthContext, @Param('key') key: string, @Body(new ZodPipe(templateConfigSchema)) body: z.output<typeof templateConfigSchema>) {
    return this.config.updateTemplate(auth, key, body);
  }

  @Delete('templates/:key')
  @HttpCode(204)
  resetTemplate(@Auth() auth: AuthContext, @Param('key') key: string, @Body(new ZodPipe(justified)) body: z.output<typeof justified>) {
    return this.config.resetTemplate(auth, key, body.justification);
  }

  @Post('pages')
  @HttpCode(204)
  createPage(@Auth() auth: AuthContext, @Body(new ZodPipe(pageCreateSchema)) body: z.output<typeof pageCreateSchema>) {
    return this.config.createPage(auth, body);
  }

  @Put('pages/:slug')
  @HttpCode(204)
  updatePage(@Auth() auth: AuthContext, @Param('slug') slug: string, @Body(new ZodPipe(pageConfigSchema)) body: z.output<typeof pageConfigSchema>) {
    return this.config.updatePage(auth, slug, body);
  }
}
