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
} from '@agriome/shared';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { Database, type Queryable } from '../db/database';
import { TemplateService } from '../mail/template.service';
import { isTemplateKey, TEMPLATES } from '../mail/templates';
import { SettingsService } from '../settings/settings.service';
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
      const clash = await this.db.one('SELECT 1 FROM sections WHERE slug = $1', [f.slug], q);
      if (clash) throw new ConflictException('A section with that slug exists');
      await q.query(
        `INSERT INTO sections (slug, title, abbreviation, scope, accepts_submissions, sort_order)
         VALUES ($1, $2, $3, $4, coalesce($5, true), coalesce($6, 100))`,
        [f.slug, f.title, f.abbreviation, f.scope, f.accepts_submissions ?? null, f.sort_order ?? null],
      );
    });
  }

  async updateSection(auth: AuthContext, id: number, body: z.output<typeof sectionConfigSchema>) {
    const { justification, ...f } = body;
    const before = await this.db.one('SELECT * FROM sections WHERE id = $1', [id]);
    if (!before) throw new NotFoundException('No such section');
    const set = setClause(f);
    await this.audited(auth, 'admin.section_updated', `section:${id}`, justification, { before, changes: f }, async (q) => {
      await q.query(`UPDATE sections SET ${set.sql} WHERE id = $1`, [id, ...set.values]);
    });
  }

  // ---------------------------------------------------- article types

  async updateArticleType(auth: AuthContext, type: string, body: z.output<typeof articleTypeConfigSchema>) {
    if (!(ARTICLE_TYPES as readonly string[]).includes(type)) throw new NotFoundException('No such article type');
    const { justification, ...f } = body;
    const before = await this.db.one('SELECT * FROM article_type_settings WHERE article_type = $1', [type]);
    const set = setClause({ ...f, updated_at: new Date(), updated_by: auth.user.id });
    await this.audited(auth, 'admin.article_type_updated', `article_type:${type}`, justification, { before, changes: f }, async (q) => {
      await q.query(`UPDATE article_type_settings SET ${set.sql} WHERE article_type = $1`, [type as ArticleType, ...set.values]);
    });
  }

  // ------------------------------------------------------ review form

  async updateReviewField(auth: AuthContext, field: string, body: z.output<typeof reviewFormFieldSchema>) {
    const before = await this.db.one('SELECT * FROM review_form_settings WHERE field = $1', [field]);
    if (!before) throw new NotFoundException('No such review form field');
    const { justification, ...f } = body;
    const set = setClause({ ...f, updated_at: new Date(), updated_by: auth.user.id });
    await this.audited(auth, 'admin.review_form_updated', `review_form:${field}`, justification, { before, changes: f }, async (q) => {
      await q.query(`UPDATE review_form_settings SET ${set.sql} WHERE field = $1`, [field, ...set.values]);
    });
  }

  // --------------------------------------------------------- settings

  async listSettings() {
    const values = await this.settings.all();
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
    }
    const before = await this.settings.get(key, null);
    await this.audited(auth, 'admin.setting_updated', `setting:${key}`, body.justification, { before, after: value }, async (q) => {
      await q.query(
        `INSERT INTO journal_settings (key, value, updated_at, updated_by) VALUES ($1, $2, now(), $3)
         ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = now(), updated_by = $3`,
        [key, JSON.stringify(value), auth.user.id],
      );
    });
  }

  // -------------------------------------------------------- templates

  async updateTemplate(auth: AuthContext, key: string, body: z.output<typeof templateConfigSchema>) {
    if (!isTemplateKey(key)) throw new NotFoundException('No such template');
    const unknown = [...`${body.subject} ${body.body}`.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)]
      .map((m) => m[1]!)
      .filter((v) => !(TEMPLATES[key].variables as string[]).includes(v));
    if (unknown.length > 0) throw new BadRequestException(`Unknown placeholders: ${[...new Set(unknown)].join(', ')}`);
    if (TEMPLATES[key].kind === 'email' && body.subject.trim().length === 0) throw new BadRequestException('An email needs a subject');
    const before = await this.templates.source(key);
    await this.audited(auth, 'admin.template_updated', `template:${key}`, body.justification, { before, after: { subject: body.subject, body: body.body } }, async (q) => {
      await q.query(
        `INSERT INTO email_templates (key, subject, body, updated_at, updated_by) VALUES ($1, $2, $3, now(), $4)
         ON CONFLICT (key) DO UPDATE SET subject = $2, body = $3, updated_at = now(), updated_by = $4`,
        [key, body.subject, body.body, auth.user.id],
      );
    });
  }

  async resetTemplate(auth: AuthContext, key: string, justification: string) {
    if (!isTemplateKey(key)) throw new NotFoundException('No such template');
    const before = await this.templates.source(key);
    await this.audited(auth, 'admin.template_reset', `template:${key}`, justification, { before }, async (q) => {
      await q.query('DELETE FROM email_templates WHERE key = $1', [key]);
    });
  }

  // ------------------------------------------------------------ pages

  async createPage(auth: AuthContext, body: z.output<typeof pageCreateSchema>) {
    const { justification, ...p } = body;
    await this.audited(auth, 'admin.page_created', `page:${p.slug}`, justification, { title: p.title, kind: p.kind }, async (q) => {
      const clash = await this.db.one('SELECT 1 FROM site_pages WHERE slug = $1', [p.slug], q);
      if (clash) throw new ConflictException('A page with that slug exists');
      await q.query(
        `INSERT INTO site_pages (slug, kind, title, body_markdown, sort_order, updated_by) VALUES ($1, $2, $3, $4, coalesce($5, 100), $6)`,
        [p.slug, p.kind, p.title, p.body_markdown, p.sort_order ?? null, auth.user.id],
      );
    });
  }

  async updatePage(auth: AuthContext, slug: string, body: z.output<typeof pageConfigSchema>) {
    const before = await this.db.one<{ title: string; body_markdown: string }>('SELECT title, body_markdown FROM site_pages WHERE slug = $1', [slug]);
    if (!before) throw new NotFoundException('No such page');
    const { justification, ...p } = body;
    await this.audited(auth, 'admin.page_updated', `page:${slug}`, justification, { before, after: { title: p.title, body_markdown: p.body_markdown } }, async (q) => {
      await q.query(
        `UPDATE site_pages SET title = $2, body_markdown = $3, kind = coalesce($4, kind), sort_order = coalesce($5, sort_order),
                updated_at = now(), updated_by = $6 WHERE slug = $1`,
        [slug, p.title, p.body_markdown, p.kind ?? null, p.sort_order ?? null, auth.user.id],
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
  async overview() {
    const [sections, articleTypes, reviewForm, settings, templates, pages] = await Promise.all([
      this.db.query('SELECT * FROM sections ORDER BY sort_order, id'),
      this.db.query('SELECT * FROM article_type_settings ORDER BY sort_order'),
      this.db.query('SELECT field, label, help_text, sort_order FROM review_form_settings ORDER BY sort_order'),
      this.config.listSettings(),
      this.templates.list(),
      this.db.query('SELECT slug, kind, title, body_markdown, sort_order, updated_at FROM site_pages ORDER BY kind, sort_order'),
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
