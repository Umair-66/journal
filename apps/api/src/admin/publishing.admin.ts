import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  issueAssignSchema,
  issueCreateSchema,
  issueOrderSchema,
  issuePublishSchema,
  issueUpdateSchema,
  justified,
  noticeSchema,
  ROLE_ADMIN_ROLES,
} from '@agriome/shared';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { Database } from '../db/database';
import { IssuesService } from '../publishing/issues.service';
import { NoticesService } from '../publishing/notices.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@Controller('admin/articles')
@Roles(...ROLE_ADMIN_ROLES)
export class AdminArticlesController {
  constructor(
    private readonly db: Database,
    private readonly notices: NoticesService,
  ) {}

  // Every article and notice, published or not.
  @Get()
  async list(@Query('q') q?: string) {
    const { rows } = await this.db.query(
      `SELECT a.id, a.kind, coalesce(a.title, s.title) AS title, a.doi, a.slug, a.published_at, a.retracted_at,
              a.concern_at, a.related_article_id, s.reference, s.stage, i.volume, i.number AS issue
         FROM articles a
         LEFT JOIN submissions s ON s.id = a.submission_id
         LEFT JOIN issues i ON i.id = a.issue_id
        WHERE ($1::text IS NULL OR coalesce(a.title, s.title) ILIKE '%' || $1 || '%' OR a.doi ILIKE '%' || $1 || '%'
               OR s.reference ILIKE '%' || $1 || '%')
        ORDER BY a.created_at DESC LIMIT 100`,
      [q || null],
    );
    return rows;
  }

  // Correction, retraction or expression of concern.
  @Post(':id/notices')
  notice(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(noticeSchema)) body: z.output<typeof noticeSchema>) {
    return this.notices.publish(auth, id, body);
  }
}

@Controller('admin/issues')
@Roles(...ROLE_ADMIN_ROLES)
export class AdminIssuesController {
  constructor(private readonly issues: IssuesService) {}

  @Get()
  list() {
    return this.issues.list();
  }

  @Post()
  create(@Auth() auth: AuthContext, @Body(new ZodPipe(issueCreateSchema)) body: z.output<typeof issueCreateSchema>) {
    return this.issues.create(auth, body);
  }

  @Get(':id')
  detail(@Param('id', uuid) id: string) {
    return this.issues.detail(id);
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
