import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators';
import { Database } from '../db/database';
import { JournalId } from '../tenancy/tenancy';

export interface SectionRow {
  id: number;
  slug: string;
  title: string;
  abbreviation: string;
  scope: string;
  accepts_submissions: boolean;
  subtopics: string[];
}

@Controller('sections')
export class SectionsController {
  constructor(private readonly db: Database) {}

  @Public()
  @Get()
  async list(@JournalId() journalId: string): Promise<SectionRow[]> {
    const { rows } = await this.db.query<SectionRow>(
      `SELECT id, slug, title, abbreviation, scope, accepts_submissions, subtopics
         FROM sections WHERE journal_id = $1 ORDER BY sort_order, id`,
      [journalId],
    );
    return rows;
  }
}
