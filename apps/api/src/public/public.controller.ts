import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, Req } from '@nestjs/common';
import { checklistFor, contactSchema } from '@jbi/shared';
import type { z } from 'zod';
import { Public } from '../auth/decorators';
import { RateLimit } from '../common/rate-limit';
import type { ApiRequest } from '../common/request';
import { ZodPipe } from '../common/zod.pipe';
import { Database } from '../db/database';
import { SettingsService } from '../settings/settings.service';
import { AllowSuspended, CurrentJournal, JournalId, JournalsService, type Journal } from '../tenancy/tenancy';
import { PublicService } from './public.service';

// The public portal's data. No session, no personal data beyond what is
// published with an article. Every route reads the journal the site is
// served for (Phase 9).
@Controller('public')
@Public()
export class PublicController {
  constructor(
    private readonly pub: PublicService,
    private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly journals: JournalsService,
  ) {}

  // Which journal this site is, and whether it is open: answered even while
  // the journal is suspended, so the site can say so. article_url is the
  // canonical address of an article page (its primary domain), which the
  // Scholar tags and citations use, as the publish gate does.
  @Get('journal')
  @AllowSuspended()
  journal(@CurrentJournal() journal: Journal) {
    return {
      slug: journal.slug,
      name: journal.name,
      short_code: journal.short_code,
      status: journal.status,
      article_url: this.journals.link(journal, '/articles/{slug}'),
    };
  }

  @Get('site')
  site(@JournalId() journalId: string) {
    return this.pub.site(journalId);
  }

  @Get('home')
  async home(@JournalId() journalId: string) {
    const [issues, recent] = await Promise.all([this.pub.issues(journalId), this.pub.recent(journalId, 10)]);
    const latest = issues[0] ? await this.pub.issue(journalId, issues[0].volume, issues[0].number) : null;
    return { latest_issue: latest, recent };
  }

  @Get('pages/:slug')
  page(@JournalId() journalId: string, @Param('slug') slug: string) {
    return this.pub.page(journalId, slug);
  }

  @Get('board')
  board(@JournalId() journalId: string) {
    return this.pub.board(journalId);
  }

  @Get('board-members')
  boardMembers(@JournalId() journalId: string) {
    return this.pub.boardMembers(journalId);
  }

  @Get('announcements')
  announcements(@JournalId() journalId: string) {
    return this.pub.announcements(journalId);
  }

  @Post('contact')
  @HttpCode(202)
  @RateLimit('contact')
  contact(
    @JournalId() journalId: string,
    @Req() req: ApiRequest,
    @Body(new ZodPipe(contactSchema)) body: z.output<typeof contactSchema>,
  ) {
    return this.pub.contact(journalId, body, req.ip);
  }

  @Get('issues')
  issues(@JournalId() journalId: string) {
    return this.pub.issues(journalId);
  }

  @Get('issues/:volume/:number')
  issue(
    @JournalId() journalId: string,
    @Param('volume', ParseIntPipe) volume: number,
    @Param('number', ParseIntPipe) number: number,
  ) {
    return this.pub.issue(journalId, volume, number);
  }

  @Get('articles/:slug')
  article(@JournalId() journalId: string, @Param('slug') slug: string) {
    return this.pub.article(journalId, slug);
  }

  @Get('search')
  search(@JournalId() journalId: string, @Query('q') q = '') {
    return this.pub.search(journalId, q);
  }

  @Get('article-types')
  async articleTypes(@JournalId() journalId: string) {
    const { rows } = await this.db.query(
      `SELECT article_type, label, min_words, max_words, abstract_words, notes FROM article_type_settings
        WHERE journal_id = $1 ORDER BY sort_order`,
      [journalId],
    );
    return rows;
  }

  // What an author confirms on submitting, under the journal's review model.
  @Get('checklist')
  async checklist(@JournalId() journalId: string) {
    return checklistFor(await this.settings.reviewModel(journalId));
  }
}
