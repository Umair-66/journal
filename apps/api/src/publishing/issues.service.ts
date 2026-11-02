import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { issueCreateSchema, issueOrderSchema, issueUpdateSchema } from '@jbi/shared';
import type { z } from 'zod';
import { AdminAudit } from '../admin/admin-audit';
import type { AuthContext } from '../auth/auth-context';
import { Database, type Queryable } from '../db/database';
import { SettingsService } from '../settings/settings.service';
import { assertIssueGate } from '../workflow/gates';
import { PublicationService } from './publication.service';

export interface IssueRow {
  id: number;
  journal_id: string;
  public_id: string;
  volume: number;
  number: number;
  year: number;
  title: string | null;
  status: 'future' | 'in_preparation' | 'published';
  scheduled_for: string;
  published_at: Date | null;
  doi: string | null;
}

// Issue hooks: DOI minting when an article joins an issue, the per-article
// publish gate when the issue goes out (Phase 3), and a fresh Crossref
// deposit once it has (Phase 4).
export interface IssueHooks {
  // Returns details (e.g. the DOI minted) recorded with the audit event.
  onAssigned?(articleId: string, issue: IssueRow, q: Queryable): Promise<Record<string, unknown> | void>;
  beforePublish?(journalId: string, articleId: string, q: Queryable): Promise<void>;
  // After the issue is published, for every article in it.
  afterPublish?(journalId: string, articleId: string, q: Queryable): Promise<void>;
}

@Injectable()
export class IssuesService {
  private hooks: IssueHooks = {};

  constructor(
    private readonly db: Database,
    private readonly log: AdminAudit,
    private readonly settings: SettingsService,
    private readonly publication: PublicationService,
  ) {}

  useHooks(hooks: IssueHooks): void {
    this.hooks = { ...this.hooks, ...hooks };
  }

  async list(journalId: string) {
    const { rows } = await this.db.query(
      `SELECT i.public_id AS id, i.volume, i.number, i.year, i.title, i.status, i.scheduled_for::text, i.published_at, i.doi,
              (SELECT count(*)::int FROM articles a WHERE a.issue_id = i.id) AS articles,
              (SELECT count(*)::int FROM articles a JOIN submissions s ON s.id = a.submission_id
                WHERE a.issue_id = i.id AND a.kind = 'article' AND s.article_type = 'research_article') AS research_articles
         FROM issues i WHERE i.journal_id = $1 ORDER BY i.volume DESC, i.number DESC`,
      [journalId],
    );
    return rows;
  }

  async detail(journalId: string, publicId: string) {
    const issue = await this.byPublicId(journalId, publicId);
    const { rows: articles } = await this.db.query(
      `SELECT a.id, a.kind, coalesce(a.title, s.title) AS title, a.doi, a.slug, a.first_page, a.last_page,
              a.issue_position, a.published_at, a.galley_key IS NOT NULL AS has_galley, s.article_type, s.reference, s.stage
         FROM articles a LEFT JOIN submissions s ON s.id = a.submission_id
        WHERE a.issue_id = $1 AND a.journal_id = $2
        ORDER BY a.issue_position NULLS LAST, a.first_page NULLS LAST, a.created_at`,
      [issue.id, journalId],
    );
    // Articles that could join this issue: accepted, in production or online
    // first, and not in an issue yet.
    const { rows: candidates } = await this.db.query(
      `SELECT a.id, s.title, s.reference, s.article_type, s.stage, a.doi, a.published_at
         FROM articles a JOIN submissions s ON s.id = a.submission_id
        WHERE a.journal_id = $1 AND a.issue_id IS NULL AND a.kind = 'article'
        ORDER BY s.accepted_at`,
      [journalId],
    );
    const minimum = await this.settings.number(journalId, 'issue_min_research_articles', 5);
    return { ...issue, id: issue.public_id, articles, candidates, minimum_research_articles: minimum };
  }

  async create(auth: AuthContext, body: z.output<typeof issueCreateSchema>) {
    return this.db.tx(async (q) => {
      const clash = await this.db.one('SELECT 1 FROM issues WHERE journal_id = $3 AND volume = $1 AND number = $2', [
        body.volume,
        body.number,
        auth.journalId,
      ], q);
      if (clash) throw new ConflictException(`Volume ${body.volume}, issue ${body.number} already exists`);
      const { rows } = await q.query<{ id: number; public_id: string }>(
        `INSERT INTO issues (journal_id, volume, number, year, title, scheduled_for, status)
         VALUES ($6, $1, $2, $3, $4, $5, 'future') RETURNING id, public_id`,
        [body.volume, body.number, body.year, body.title, body.scheduled_for, auth.journalId],
      );
      const issue = rows[0]!;
      await this.log.record(
        auth,
        {
          action: 'admin.issue_created',
          subjectType: 'issue',
          subjectId: issue.public_id,
          justification: body.justification,
          payload: { volume: body.volume, number: body.number, year: body.year, scheduled_for: body.scheduled_for },
        },
        q,
      );
      return { id: issue.public_id };
    });
  }

  // Title, scheduled date, and status before publication (future →
  // in preparation = scheduled and being assembled).
  async update(auth: AuthContext, publicId: string, body: z.output<typeof issueUpdateSchema>) {
    await this.db.tx(async (q) => {
      const issue = await this.byPublicId(auth.journalId, publicId, q, true);
      if (issue.status === 'published') throw new ConflictException('A published issue cannot be changed');
      await q.query(
        `UPDATE issues SET title = CASE WHEN $2 THEN $3 ELSE title END,
                           scheduled_for = coalesce($4::date, scheduled_for),
                           status = coalesce($5::issue_status, status)
          WHERE id = $1 AND journal_id = $6`,
        [issue.id, body.title !== undefined, body.title ?? null, body.scheduled_for ?? null, body.status ?? null, auth.journalId],
      );
      await this.log.record(
        auth,
        { action: 'admin.issue_updated', subjectType: 'issue', subjectId: publicId, justification: body.justification, payload: { title: body.title, scheduled_for: body.scheduled_for, status: body.status } },
        q,
      );
    });
  }

  async assign(auth: AuthContext, publicId: string, articleId: string, justification: string) {
    await this.db.tx(async (q) => {
      const issue = await this.byPublicId(auth.journalId, publicId, q, true);
      if (issue.status === 'published') throw new ConflictException('Articles cannot be added to a published issue');
      const article = await this.publication.article(auth.journalId, articleId, q, true);
      if (article.kind !== 'article') throw new UnprocessableEntityException('Notices are not placed in issues');
      if (article.issue_id !== null) throw new ConflictException('The article is already in an issue');
      const { rows } = await q.query<{ next: number }>(
        'SELECT coalesce(max(issue_position), 0) + 1 AS next FROM articles WHERE issue_id = $1 AND journal_id = $2',
        [issue.id, auth.journalId],
      );
      await q.query('UPDATE articles SET issue_id = $2, issue_position = $3 WHERE id = $1 AND journal_id = $4', [
        articleId,
        issue.id,
        rows[0]!.next,
        auth.journalId,
      ]);
      const minted = (await this.hooks.onAssigned?.(articleId, issue, q)) ?? {};
      await this.log.record(auth, { action: 'admin.issue_article_added', subjectType: 'issue', subjectId: publicId, justification, payload: { article_id: articleId, ...minted } }, q);
    });
  }

  async unassign(auth: AuthContext, publicId: string, articleId: string, justification: string) {
    await this.db.tx(async (q) => {
      const issue = await this.byPublicId(auth.journalId, publicId, q, true);
      if (issue.status === 'published') throw new ConflictException('Articles cannot be removed from a published issue');
      const article = await this.publication.article(auth.journalId, articleId, q, true);
      if (article.issue_id !== issue.id) throw new NotFoundException('The article is not in this issue');
      // Its DOI encodes this issue: a DOI is permanent, so the article stays.
      if (article.doi) throw new ConflictException('The article already has a DOI in this issue and cannot be moved');
      await q.query(
        'UPDATE articles SET issue_id = NULL, issue_position = NULL, first_page = NULL, last_page = NULL WHERE id = $1 AND journal_id = $2',
        [articleId, auth.journalId],
      );
      await this.log.record(auth, { action: 'admin.issue_article_removed', subjectType: 'issue', subjectId: publicId, justification, payload: { article_id: articleId } }, q);
    });
  }

  // Sets the order and page ranges of the issue's articles.
  async order(auth: AuthContext, publicId: string, body: z.output<typeof issueOrderSchema>) {
    await this.db.tx(async (q) => {
      const issue = await this.byPublicId(auth.journalId, publicId, q, true);
      if (issue.status === 'published') throw new ConflictException('A published issue cannot be reordered');
      const { rows } = await q.query<{ id: string }>('SELECT id FROM articles WHERE issue_id = $1 AND journal_id = $2', [
        issue.id,
        auth.journalId,
      ]);
      const inIssue = new Set(rows.map((r) => r.id));
      const listed = body.articles.map((a) => a.article_id);
      if (listed.length !== inIssue.size || listed.some((id) => !inIssue.has(id)) || new Set(listed).size !== listed.length) {
        throw new UnprocessableEntityException('List every article in the issue exactly once');
      }
      let lastPage = 0;
      for (const a of body.articles) {
        if ((a.first_page === null) !== (a.last_page === null)) {
          throw new UnprocessableEntityException('Give both first and last page, or neither');
        }
        if (a.first_page !== null && a.last_page !== null) {
          if (a.last_page < a.first_page) throw new UnprocessableEntityException('A last page is before its first page');
          if (a.first_page <= lastPage) throw new UnprocessableEntityException('Page ranges overlap or are out of order');
          lastPage = a.last_page;
        }
      }
      for (const [i, a] of body.articles.entries()) {
        await q.query('UPDATE articles SET issue_position = $2, first_page = $3, last_page = $4 WHERE id = $1 AND journal_id = $5', [
          a.article_id,
          i + 1,
          a.first_page,
          a.last_page,
          auth.journalId,
        ]);
      }
      await this.log.record(auth, { action: 'admin.issue_reordered', subjectType: 'issue', subjectId: publicId, justification: body.justification, payload: { articles: body.articles } }, q);
    });
  }

  // The issue gate as a function of an issue id: gathers the facts, then
  // assertIssueGate decides. Throws GateError naming every failed check.
  async assertIssuePublishable(
    journalId: string,
    issueId: number,
    override?: { justification: string },
    q: Queryable = this.db,
  ): Promise<void> {
    const issue = await this.db.one<IssueRow>('SELECT * FROM issues WHERE id = $1 AND journal_id = $2', [issueId, journalId], q);
    if (!issue) throw new NotFoundException('No such issue');
    const counts = await this.db.one<{ total: number; research: number; without_doi: number }>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE a.kind = 'article' AND s.article_type = 'research_article')::int AS research,
              count(*) FILTER (WHERE a.doi IS NULL)::int AS without_doi
         FROM articles a LEFT JOIN submissions s ON s.id = a.submission_id WHERE a.issue_id = $1 AND a.journal_id = $2`,
      [issueId, journalId],
      q,
    );
    assertIssueGate({
      status: issue.status,
      totalArticles: counts!.total,
      researchArticles: counts!.research,
      articlesWithoutDoi: counts!.without_doi,
      minimumResearchArticles: await this.settings.number(journalId, 'issue_min_research_articles', 5, q),
      override,
    });
  }

  async publish(auth: AuthContext, publicId: string, justification: string, override?: { justification: string }) {
    await this.db.tx(async (q) => {
      const issue = await this.byPublicId(auth.journalId, publicId, q, true);
      await this.assertIssuePublishable(auth.journalId, issue.id, override, q);
      const { rows: articles } = await q.query<{ id: string; published_at: Date | null }>(
        'SELECT id, published_at FROM articles WHERE issue_id = $1 AND journal_id = $2 ORDER BY issue_position',
        [issue.id, auth.journalId],
      );
      for (const a of articles) {
        if (!a.published_at) await this.hooks.beforePublish?.(auth.journalId, a.id, q);
      }
      if (override) {
        const research = await this.db.one<{ n: number }>(
          `SELECT count(*)::int AS n FROM articles a JOIN submissions s ON s.id = a.submission_id
            WHERE a.issue_id = $1 AND a.journal_id = $2 AND a.kind = 'article' AND s.article_type = 'research_article'`,
          [issue.id, auth.journalId],
          q,
        );
        await this.log.record(
          auth,
          {
            action: 'admin.issue_gate_overridden',
            subjectType: 'issue',
            subjectId: publicId,
            justification: override.justification,
            payload: { research_articles: research!.n, minimum: await this.settings.number(auth.journalId, 'issue_min_research_articles', 5, q) },
          },
          q,
        );
      }
      await q.query(`UPDATE issues SET status = 'published', published_at = now() WHERE id = $1 AND journal_id = $2`, [
        issue.id,
        auth.journalId,
      ]);
      for (const a of articles) await this.publication.markPublished(auth.journalId, a.id, q);
      for (const a of articles) await this.hooks.afterPublish?.(auth.journalId, a.id, q);
      await this.log.record(
        auth,
        { action: 'admin.issue_published', subjectType: 'issue', subjectId: publicId, justification, payload: { articles: articles.length, overridden: Boolean(override) } },
        q,
      );
    });
  }

  async byPublicId(journalId: string, publicId: string, q: Queryable = this.db, lock = false): Promise<IssueRow> {
    const row = await this.db.one<IssueRow>(
      `SELECT *, scheduled_for::text AS scheduled_for FROM issues WHERE public_id = $1 AND journal_id = $2${lock ? ' FOR UPDATE' : ''}`,
      [publicId, journalId],
      q,
    );
    if (!row) throw new NotFoundException('No such issue');
    return row;
  }
}
