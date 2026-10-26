import { Injectable, NotFoundException } from '@nestjs/common';
import type { ArticleKind } from '@agriome/shared';
import { Database, type Queryable } from '../db/database';

export interface ArticleRow {
  id: string;
  submission_id: string | null;
  issue_id: number | null;
  slug: string;
  doi: string | null;
  first_page: number | null;
  last_page: number | null;
  published_at: Date | null;
  galley_key: string | null;
  licence: string;
  kind: ArticleKind;
  related_article_id: string | null;
  title: string | null;
  notice_text: string | null;
  retracted_at: Date | null;
  concern_at: Date | null;
  issue_position: number | null;
}

// Making an article public. Every path to publication — online first, an
// issue going out, a notice — ends here, so the side effects are the same:
// the date is set once, the submission reaches its final stage, and the
// article becomes searchable.
@Injectable()
export class PublicationService {
  constructor(private readonly db: Database) {}

  async article(id: string, q: Queryable = this.db, lock = false): Promise<ArticleRow> {
    const row = await this.db.one<ArticleRow>(`SELECT * FROM articles WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id], q);
    if (!row) throw new NotFoundException('No such article');
    return row;
  }

  async markPublished(articleId: string, q: Queryable): Promise<void> {
    await q.query('UPDATE articles SET published_at = coalesce(published_at, now()) WHERE id = $1', [articleId]);
    await q.query(
      `UPDATE submissions SET stage = 'published', closed_at = coalesce(closed_at, now())
        WHERE id = (SELECT submission_id FROM articles WHERE id = $1)`,
      [articleId],
    );
    await q.query('SELECT refresh_article_search($1)', [articleId]);
  }
}
