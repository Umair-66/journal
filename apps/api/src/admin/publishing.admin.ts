import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  articleLicenceSchema,
  issueAssignSchema,
  issueCreateSchema,
  issueOrderSchema,
  issuePublishSchema,
  issueUpdateSchema,
  justified,
  manualArticleSchema,
  MAX_UPLOAD_BYTES,
  noticeSchema,
  redepositSchema,
  ROLE_ADMIN_ROLES,
} from '@jbi/shared';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { RateLimit } from '../common/rate-limit';
import { ZodPipe } from '../common/zod.pipe';
import { Database } from '../db/database';
import { DepositsService } from '../deposits/deposits.service';
import { AdminAudit } from './admin-audit';
import { IssuesService } from '../publishing/issues.service';
import { ManualArticlesService } from '../publishing/manual.service';
import { NoticesService } from '../publishing/notices.service';
import type { UploadedFile as Upload } from '../submissions/files.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('admin/articles')
@Roles(...ROLE_ADMIN_ROLES)
export class AdminArticlesController {
  constructor(
    private readonly db: Database,
    private readonly notices: NoticesService,
    private readonly deposits: DepositsService,
    private readonly log: AdminAudit,
    private readonly manual: ManualArticlesService,
  ) {}

  // Every article and notice, published or not, with its deposit status.
  @Get()
  async list(@Auth() auth: AuthContext, @Query('q') q?: string) {
    const { rows } = await this.db.query(
      `SELECT a.id, a.kind, coalesce(a.title, s.title) AS title, a.doi, a.slug, a.published_at, a.retracted_at,
              a.concern_at, a.related_article_id, s.reference, s.stage, i.volume, i.number AS issue,
              a.suspended_at, a.suspended_reason, a.entered_manually, a.galley_key IS NOT NULL AS has_galley, a.licence,
              coalesce((SELECT json_object_agg(d.target, d.status) FROM deposits d WHERE d.article_id = a.id), '{}') AS deposits
         FROM articles a
         LEFT JOIN submissions s ON s.id = a.submission_id
         LEFT JOIN issues i ON i.id = a.issue_id
        WHERE a.journal_id = $2
          AND ($1::text IS NULL OR coalesce(a.title, s.title) ILIKE '%' || $1 || '%' OR a.doi ILIKE '%' || $1 || '%'
               OR s.reference ILIKE '%' || $1 || '%')
        ORDER BY a.created_at DESC LIMIT 100`,
      [q || null, auth.journalId],
    );
    return rows;
  }

  // Back-content or an editorial, entered by hand (Phase 1R).
  @Post('manual')
  enter(@Auth() auth: AuthContext, @Body(new ZodPipe(manualArticleSchema)) body: z.output<typeof manualArticleSchema>) {
    return this.manual.create(auth, body);
  }

  @Post(':id/galley')
  @HttpCode(204)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  @RateLimit('upload')
  galley(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @UploadedFile() file: Upload | undefined,
    @Body(new ZodPipe(justified)) body: z.output<typeof justified>,
  ) {
    return this.manual.uploadGalley(auth, id, file, body.justification);
  }

  @Post(':id/publish')
  @HttpCode(204)
  publish(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(justified)) body: z.output<typeof justified>) {
    return this.manual.publish(auth, id, body.justification);
  }

  // Suspension takes an article out of public view without deleting it; an
  // unpublished one cannot publish while suspended (the publish gate's
  // publication block). One name for both, "suspend" (Phase 1R).
  @Post(':id/suspend')
  @HttpCode(204)
  async suspend(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(justified)) body: z.output<typeof justified>) {
    await this.db.tx(async (q) => {
      const { rowCount } = await q.query(
        'UPDATE articles SET suspended_at = now(), suspended_reason = $2 WHERE id = $1 AND journal_id = $3 AND suspended_at IS NULL',
        [id, body.justification, auth.journalId],
      );
      if (!rowCount) throw new ConflictException('No such article, or it is already suspended');
      await this.log.record(auth, { action: 'admin.article_suspended', subjectType: 'article', subjectId: id, justification: body.justification }, q);
    });
  }

  @Post(':id/unsuspend')
  @HttpCode(204)
  async unsuspend(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(justified)) body: z.output<typeof justified>) {
    await this.db.tx(async (q) => {
      const { rowCount } = await q.query(
        'UPDATE articles SET suspended_at = NULL, suspended_reason = NULL WHERE id = $1 AND journal_id = $2 AND suspended_at IS NOT NULL',
        [id, auth.journalId],
      );
      if (!rowCount) throw new ConflictException('No such article, or it is not suspended');
      await this.log.record(auth, { action: 'admin.article_unsuspended', subjectType: 'article', subjectId: id, justification: body.justification }, q);
    });
  }

  // The licence (R5), shown on the article page when set. A published
  // article's licence was granted to readers when it appeared, so once set it
  // cannot be changed or cleared (409); an empty one may still be filled in.
  @Put(':id/licence')
  @HttpCode(204)
  async licence(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(articleLicenceSchema)) body: z.output<typeof articleLicenceSchema>,
  ) {
    await this.db.tx(async (q) => {
      const a = await this.db.one<{ licence: string; published_at: Date | null }>(
        'SELECT licence, published_at FROM articles WHERE id = $1 AND journal_id = $2 FOR UPDATE',
        [id, auth.journalId],
        q,
      );
      if (!a) throw new NotFoundException('No such article');
      if (a.published_at && a.licence !== '' && a.licence !== body.licence) {
        throw new ConflictException('A published article keeps the licence it was published under');
      }
      await q.query('UPDATE articles SET licence = $2 WHERE id = $1 AND journal_id = $3', [id, body.licence, auth.journalId]);
      await this.log.record(
        auth,
        { action: 'admin.article_licence_set', subjectType: 'article', subjectId: id, justification: body.justification, payload: { before: a.licence, after: body.licence } },
        q,
      );
    });
  }

  // Correction, retraction or expression of concern.
  @Post(':id/notices')
  notice(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(noticeSchema)) body: z.output<typeof noticeSchema>) {
    return this.notices.publish(auth, id, body);
  }

  // Re-trigger a deposit — a failed one, or a fresh one after a change.
  @Post(':id/redeposit')
  async redeposit(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(redepositSchema)) body: z.output<typeof redepositSchema>) {
    const row =
      body.target === 'crossref'
        ? await this.deposits.depositCrossref(auth.journalId, auth, id)
        : await this.deposits.preserve(auth.journalId, auth, id);
    await this.log.record(auth, { action: 'admin.redeposit', subjectType: 'article', subjectId: id, justification: body.justification, payload: { target: body.target, status: row.status } });
    return row;
  }
}

@Controller('admin/issues')
@Roles(...ROLE_ADMIN_ROLES)
export class AdminIssuesController {
  constructor(private readonly issues: IssuesService) {}

  @Get()
  list(@Auth() auth: AuthContext) {
    return this.issues.list(auth.journalId);
  }

  @Post()
  create(@Auth() auth: AuthContext, @Body(new ZodPipe(issueCreateSchema)) body: z.output<typeof issueCreateSchema>) {
    return this.issues.create(auth, body);
  }

  @Get(':id')
  detail(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.issues.detail(auth.journalId, id);
  }

  @Patch(':id')
  @HttpCode(204)
  update(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(issueUpdateSchema)) body: z.output<typeof issueUpdateSchema>) {
    return this.issues.update(auth, id, body);
  }

  @Post(':id/articles')
  @HttpCode(204)
  assign(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(issueAssignSchema)) body: z.output<typeof issueAssignSchema>) {
    return this.issues.assign(auth, id, body.article_id, body.justification);
  }

  @Delete(':id/articles/:articleId')
  @HttpCode(204)
  unassign(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Param('articleId', uuid) articleId: string,
    @Body(new ZodPipe(justified)) body: z.output<typeof justified>,
  ) {
    return this.issues.unassign(auth, id, articleId, body.justification);
  }

  @Put(':id/order')
  @HttpCode(204)
  order(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(issueOrderSchema)) body: z.output<typeof issueOrderSchema>) {
    return this.issues.order(auth, id, body);
  }

  @Post(':id/publish')
  @HttpCode(204)
  publish(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(issuePublishSchema)) body: z.output<typeof issuePublishSchema>) {
    return this.issues.publish(auth, id, body.justification, body.override);
  }
}
