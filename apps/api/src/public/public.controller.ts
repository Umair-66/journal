import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { checklistFor } from '@agriome/shared';
import { Public } from '../auth/decorators';
import { Database } from '../db/database';
import { SettingsService } from '../settings/settings.service';
import { PublicService } from './public.service';

// The public portal's data. No session, no personal data beyond what is
// published with an article.
@Controller('public')
@Public()
export class PublicController {
  constructor(
    private readonly pub: PublicService,
    private readonly db: Database,
    private readonly settings: SettingsService,
  ) {}

  @Get('site')
  site() {
    return this.pub.site();
  }

  @Get('home')
  async home() {
    const [issues, recent] = await Promise.all([this.pub.issues(), this.pub.recent(10)]);
    const latest = issues[0] ? await this.pub.issue(issues[0].volume, issues[0].number) : null;
    return { latest_issue: latest, recent };
  }

  @Get('pages/:slug')
  page(@Param('slug') slug: string) {
    return this.pub.page(slug);
  }

  @Get('board')
  board() {
    return this.pub.board();
  }

  @Get('issues')
  issues() {
    return this.pub.issues();
  }

  @Get('issues/:volume/:number')
  issue(@Param('volume', ParseIntPipe) volume: number, @Param('number', ParseIntPipe) number: number) {
    return this.pub.issue(volume, number);
  }

  @Get('articles/:slug')
  article(@Param('slug') slug: string) {
    return this.pub.article(slug);
  }

  @Get('search')
  search(@Query('q') q = '') {
    return this.pub.search(q);
  }

  @Get('article-types')
  async articleTypes() {
    const { rows } = await this.db.query(
      'SELECT article_type, label, min_words, max_words, abstract_words, notes FROM article_type_settings ORDER BY sort_order',
    );
    return rows;
  }

  // What an author confirms on submitting, under the journal's review model.
  @Get('checklist')
  async checklist() {
    return checklistFor(await this.settings.reviewModel());
  }
}
