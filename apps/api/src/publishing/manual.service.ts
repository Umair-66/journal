import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Inject, Injectable, UnprocessableEntityException } from '@nestjs/common';
import { formatReference, IN_HOUSE_ROLES, type ApiEnv, type manualArticleSchema } from '@agriome/shared';
import type { z } from 'zod';
import { AdminAudit } from '../admin/admin-audit';
import type { AuthContext } from '../auth/auth-context';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';
import { OBJECT_STORAGE, type ObjectStorage } from '../storage/storage.service';
import type { UploadedFile } from '../submissions/files.service';
import { JOURNAL_TIMEZONE, PublicationService } from './publication.service';

const PDF_MAGIC = Buffer.from('%PDF');

// Back-content and editorials entered by an admin (DELIVERY_PLAN 1R.5).
//
// The article rests on a submission row like any other, so the article page,
// Google Scholar tags, Crossref XML, OAI-PMH and search all read it the same
// way, and the in-house cap counts it. That submission never enters the
// workflow: it starts at `scheduled`, is kept out of the entering admin's own
// submissions and the production worklist, and has no review rounds. The
// article is placed in an issue (which mints its DOI), given a PDF, and
// published through the publish gate — every check applies except that the
// recorded peer-review note stands in for the reports and the accept
// decision.
@Injectable()
export class ManualArticlesService {
  constructor(
    private readonly db: Database,
    private readonly log: AdminAudit,
    private readonly publication: PublicationService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async create(auth: AuthContext, body: z.output<typeof manualArticleSchema>): Promise<{ id: string; reference: string }> {
    return this.db.tx(async (q) => {
      const section = await this.db.one('SELECT 1 FROM sections WHERE id = $1', [body.section_id], q);
      if (!section) throw new BadRequestException('No such section');

      // In-house (HEC 10%): any author holds an editorial role or is on the
      // board. The admin typing it in is not an author. Checked, like an accept
      // decision, before the article counts towards the year.
      const inHouse = await this.db.one<{ in_house: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM users u JOIN user_roles r ON r.user_id = u.id
                         WHERE r.role = ANY($1::role_name[]) AND (u.orcid = ANY($2::text[]) OR u.email = ANY($3::citext[])))
             OR EXISTS (SELECT 1 FROM board_members b WHERE b.orcid = ANY($2::text[])) AS in_house`,
        [IN_HOUSE_ROLES, body.contributors.map((c) => c.orcid), body.contributors.map((c) => c.email)],
        q,
      );
      if (inHouse!.in_house) {
        await this.publication.assertInHouseCap(Number(body.accepted_on.slice(0, 4)), q);
      }

      const { rows: counter } = await q.query<{ year: number; last_value: number }>(
        `INSERT INTO reference_counters (year, last_value)
         VALUES (extract(year FROM now() AT TIME ZONE '${JOURNAL_TIMEZONE}')::int, 1)
         ON CONFLICT (year) DO UPDATE SET last_value = reference_counters.last_value + 1
         RETURNING year, last_value`,
      );
      const reference = formatReference(counter[0]!.year, counter[0]!.last_value);

      const { rows } = await q.query<{ id: string }>(
        `INSERT INTO submissions
           (reference, section_id, article_type, title, abstract, keywords, submitter_id, stage,
            submitted_at, accepted_at, is_in_house, cover_letter, conflict_statement, funding_statement, data_statement,
            ethics_approval, biosafety_approval, ai_disclosure)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'scheduled',
                 ($8::date)::timestamptz, ($9::date)::timestamptz, $10,
                 'Not applicable: entered by the journal.', $11, $12, $13, $14, $15, $16)
         RETURNING id`,
        [
          reference, body.section_id, body.article_type, body.title, body.abstract, body.keywords, auth.user.id,
          body.received_on ?? body.accepted_on, body.accepted_on, inHouse!.in_house,
          body.conflict_statement, body.funding_statement, body.data_statement,
          body.ethics_approval, body.biosafety_approval, body.ai_disclosure,
        ],
      );
      const submissionId = rows[0]!.id;
      for (const [index, c] of body.contributors.entries()) {
        await q.query(
          `INSERT INTO contributors
             (submission_id, user_id, given_name, family_name, email, affiliation, country, orcid, is_corresponding, sort_order)
           VALUES ($1, (SELECT id FROM users WHERE email = $4 OR orcid = $7 ORDER BY (email = $4) DESC LIMIT 1),
                   $2, $3, $4, $5, $6, $7, $8, $9)`,
          [submissionId, c.given_name, c.family_name, c.email, c.affiliation, c.country, c.orcid, c.is_corresponding, index],
        );
      }

      const articleId = randomUUID();
      await q.query(
        `INSERT INTO articles (id, submission_id, slug, entered_manually, peer_review_note)
         VALUES ($1, $2, $3, true, $4)`,
        [articleId, submissionId, `pending-${articleId}`, body.peer_review_note],
      );
      await this.log.record(
        auth,
        {
          action: 'admin.article_entered',
          subjectType: 'article',
          subjectId: articleId,
          justification: body.justification,
          payload: { reference, submission_id: submissionId, is_in_house: inHouse!.in_house, peer_review_note: body.peer_review_note },
        },
        q,
      );
      return { id: articleId, reference };
    });
  }

  private async manual(articleId: string, q: Queryable) {
    const article = await this.publication.article(articleId, q, true);
    if (!article.entered_manually) throw new ConflictException('This article came through the workflow; use production');
    if (article.published_at) throw new ConflictException('The article is already published');
    return article;
  }

  // The PDF goes straight to the public bucket as the galley, as a workflow
  // galley does once its proof is signed off (D-153).
  async uploadGalley(auth: AuthContext, articleId: string, file: UploadedFile | undefined, justification: string) {
    if (!file) throw new BadRequestException('No file attached');
    if (!file.originalname.toLowerCase().endsWith('.pdf') || !file.buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
      throw new UnprocessableEntityException('The article file must be a PDF');
    }
    await this.db.tx(async (q) => {
      const article = await this.manual(articleId, q);
      const key = `galleys/${article.id}.pdf`;
      await this.storage.put(this.env.S3_BUCKET_PUBLIC, key, file.buffer, 'application/pdf');
      await q.query('UPDATE articles SET galley_key = $2 WHERE id = $1', [article.id, key]);
      await this.log.record(auth, { action: 'admin.article_galley_uploaded', subjectType: 'article', subjectId: article.id, justification, payload: { galley_key: key, bytes: file.size } }, q);
    });
  }

  // Online first, through the publish gate. Publishing its issue publishes it
  // through the same gate too.
  async publish(auth: AuthContext, articleId: string, justification: string) {
    await this.db.tx(async (q) => {
      const article = await this.manual(articleId, q);
      await this.publication.assertPublishable(article.id, q);
      await this.publication.markPublished(article.id, q);
      await this.log.record(auth, { action: 'admin.article_published', subjectType: 'article', subjectId: article.id, justification, payload: { doi: article.doi } }, q);
    });
  }
}
