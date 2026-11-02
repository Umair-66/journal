import { Controller, ForbiddenException, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { EDITORIAL_ROLES, ROLE_ADMIN_ROLES } from '@jbi/shared';
import { hasRole, type AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { ProductionService } from '../publishing/production.service';
import { PublicationService } from '../publishing/publication.service';
import { CurrentJournal, type Journal } from '../tenancy/tenancy';
import { DepositsService } from './deposits.service';

const uuid = new ParseUUIDPipe({ version: '4' });

// Deposits for one article, by the people who run its production: editors
// and layout editors (ProductionService.asProduction, 403 otherwise).
@Controller('production/articles/:id/deposits')
@Roles(...EDITORIAL_ROLES, 'layout_editor')
export class DepositsController {
  constructor(
    private readonly deposits: DepositsService,
    private readonly production: ProductionService,
    private readonly publication: PublicationService,
  ) {}

  private async guard(auth: AuthContext, articleId: string) {
    const a = await this.publication.article(auth.journalId, articleId);
    if (a.submission_id) await this.production.asProduction(auth, a.submission_id, ['editor_in_chief', 'journal_manager', 'section_editor', 'layout_editor']);
    // A notice has no submission: the Editor-in-Chief and Journal Managers only.
    else if (!hasRole(auth, 'editor_in_chief', 'journal_manager')) throw new ForbiddenException('Your role cannot deposit notices');
  }

  @Get()
  async list(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    await this.guard(auth, id);
    return this.deposits.forArticle(auth.journalId, id);
  }

  @Get('crossref.xml')
  @Header('content-type', 'application/xml; charset=utf-8')
  async preview(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    await this.guard(auth, id);
    return this.deposits.crossrefXml(auth.journalId, id);
  }

  @Post('crossref')
  async crossref(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    await this.guard(auth, id);
    return this.deposits.depositCrossref(auth.journalId, auth, id);
  }

  @Post('crossref/check')
  @HttpCode(200)
  async check(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    await this.guard(auth, id);
    return this.deposits.checkCrossref(auth.journalId, auth, id);
  }

  @Post('preservation')
  async preserve(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    await this.guard(auth, id);
    return this.deposits.preserve(auth.journalId, auth, id);
  }
}

// DOAJ export: a JSON file of article metadata to upload by hand once the
// journal is accepted into DOAJ. Site admin and Journal Manager only.
@Controller('admin/deposits')
@Roles(...ROLE_ADMIN_ROLES)
export class AdminDepositsController {
  constructor(private readonly deposits: DepositsService) {}

  @Get('doaj-export.json')
  doaj(
    @Auth() auth: AuthContext,
    @CurrentJournal() journal: Journal,
    @Res({ passthrough: true }) res: Response,
    @Query('article') article?: string | string[],
  ) {
    res.set('content-disposition', `attachment; filename="${journal.slug}-doaj-articles.json"`);
    const ids = article === undefined ? undefined : (Array.isArray(article) ? article : [article]).filter((a) => /^[0-9a-f-]{36}$/i.test(a));
    return this.deposits.doajExport(auth, ids);
  }
}
