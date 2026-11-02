import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { articleSlug, NOTICE_LABELS, noticeDoi, type noticeSchema } from '@jbi/shared';
import type { z } from 'zod';
import { AdminAudit } from '../admin/admin-audit';
import type { AuthContext } from '../auth/auth-context';
import { Database } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { PublicationService } from './publication.service';

// Corrections, retractions and expressions of concern (DELIVERY_PLAN 2 and 3):
// a new, citable article with its own DOI, linked to the original in both
// directions (notice.related_article_id → original; the original's page lists
// its notices). The original is never removed or edited — a retraction sets
// retracted_at, which puts a banner on its page.
@Injectable()
export class NoticesService {
  constructor(
    private readonly db: Database,
    private readonly log: AdminAudit,
    private readonly publication: PublicationService,
    private readonly notify: NotifyService,
  ) {}

  async publish(auth: AuthContext, originalId: string, body: z.output<typeof noticeSchema>) {
    const result = await this.db.tx(async (q) => {
      const original = await this.publication.article(auth.journalId, originalId, q, true);
      if (original.kind !== 'article') throw new UnprocessableEntityException('Notices are issued about articles, not about other notices');
      if (!original.published_at || !original.doi) throw new UnprocessableEntityException('Only a published article with a DOI can receive a notice');
      if (body.kind === 'retraction' && original.retracted_at) throw new ConflictException('The article is already retracted');

      const { rows: count } = await q.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM articles WHERE related_article_id = $1 AND kind = $2 AND journal_id = $3',
        [originalId, body.kind, auth.journalId],
      );
      const doi = noticeDoi(original.doi, body.kind, count[0]!.n + 1);
      const title = await this.db.one<{ title: string; submitter_id: string; reference: string }>(
        'SELECT title, submitter_id, reference FROM submissions WHERE id = $1 AND journal_id = $2',
        [original.submission_id, auth.journalId],
        q,
      );
      const id = randomUUID();
      await q.query(
        `INSERT INTO articles (journal_id, id, kind, related_article_id, title, notice_text, doi, slug, issue_id)
         VALUES ($8, $1, $2, $3, $4, $5, $6, $7, NULL)`,
        [id, body.kind, originalId, `${NOTICE_LABELS[body.kind]}: ${title!.title}`, body.notice_text, doi, articleSlug(doi), auth.journalId],
      );
      await this.publication.markPublished(auth.journalId, id, q);
      if (body.kind === 'retraction') {
        await q.query('UPDATE articles SET retracted_at = now() WHERE id = $1 AND journal_id = $2', [originalId, auth.journalId]);
      }
      if (body.kind === 'expression_of_concern') {
        await q.query('UPDATE articles SET concern_at = coalesce(concern_at, now()) WHERE id = $1 AND journal_id = $2', [
          originalId,
          auth.journalId,
        ]);
      }

      const payload = { notice_id: id, kind: body.kind, doi, original_id: originalId, original_doi: original.doi };
      await this.log.record(auth, { action: `admin.${body.kind}_published`, subjectType: 'article', subjectId: originalId, justification: body.justification, payload }, q);
      await this.log.record(auth, { action: `admin.${body.kind}_published`, subjectType: 'submission', subjectId: original.submission_id!, justification: body.justification, payload }, q);
      return { id, doi, slug: articleSlug(doi), original, submission: title! };
    });

    const link = await this.notify.link(auth.journalId, `/articles/${result.slug}`);
    await this.notify.user(
      auth.journalId,
      result.submission.submitter_id,
      'production_notice',
      () => ({
        reference: result.submission.reference,
        title: result.submission.title,
        event: `A ${NOTICE_LABELS[body.kind].toLowerCase()} has been published`,
        detail: body.notice_text,
        link,
      }),
      { submissionId: result.original.submission_id! },
    );
    return { id: result.id, doi: result.doi, slug: result.slug };
  }
}
