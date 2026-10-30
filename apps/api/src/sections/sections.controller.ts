import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators';
import { Database } from '../db/database';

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
  async list(): Promise<SectionRow[]> {
    const { rows } = await this.db.query<SectionRow>(
      `SELECT id, slug, title, abbreviation, scope, accepts_submissions, subtopics
         FROM sections ORDER BY sort_order, id`,
    );
    return rows;
  }
}
