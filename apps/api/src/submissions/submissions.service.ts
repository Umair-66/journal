import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ABSTRACT_WORD_LIMITS,
  wordCount,
  type ArticleType,
  formatReference,
  IN_HOUSE_ROLES,
  type ContributorView,
  type declarationsSchema,
  type metadataSchema,
  type submissionTypeSchema,
  type submitSchema,
} from '@agriome/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { actingRole, type AuthContext } from '../auth/auth-context';
import { Database, type Queryable } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { AccessService, type SubmissionRow } from './access.service';
import { AuthorViewService } from './views/author-view';

type TypeBody = z.output<typeof submissionTypeSchema>;
type MetadataBody = z.output<typeof metadataSchema>;
type DeclarationsBody = z.output<typeof declarationsSchema>;
type SubmitBody = z.output<typeof submitSchema>;

// Reference numbers follow the journal's own calendar year.
const JOURNAL_TIMEZONE = 'Asia/Karachi';

const DECLARATIONS = [
  'cover_letter',
  'conflict_statement',
  'funding_statement',
  'data_statement',
  'ethics_approval',
  'biosafety_approval',
  'ai_disclosure',
] as const;

@Injectable()
export class SubmissionsService {
  constructor(
    private readonly db: Database,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
    private readonly views: AuthorViewService,
  ) {}

  private role(auth: AuthContext) {
    return actingRole(auth, ['author']);
  }

  // ------------------------------------------------------------- step 1

  async create(auth: AuthContext, body: TypeBody): Promise<{ id: string }> {
    await this.assertSectionOpen(body.section_id);
    return this.db.tx(async (q) => {
      const { rows } = await q.query<{ id: string }>(
        `INSERT INTO submissions (section_id, article_type, title, abstract, submitter_id)
         VALUES ($1, $2, '', '', $3) RETURNING id`,
        [body.section_id, body.article_type, auth.user.id],
      );
      const id = rows[0]!.id;
      await this.audit.record(
        {
          actorId: auth.user.id,
          actorRole: this.role(auth),
          action: 'submission.created',
          subjectType: 'submission',
          subjectId: id,
          payload: { ...body },
          meta: auth.meta,
        },
        q,
      );
      return { id };
    });
  }

  async updateType(auth: AuthContext, id: string, body: TypeBody): Promise<void> {
    await this.assertSectionOpen(body.section_id);
    await this.db.tx(async (q) => {
      const s = await this.draft(auth, id, q);
      await q.query('UPDATE submissions SET section_id = $2, article_type = $3 WHERE id = $1', [
        s.id,
        body.section_id,
        body.article_type,
      ]);
      await this.record(auth, s.id, 'submission.type_updated', { ...body }, q);
    });
  }

  // ------------------------------------------------------------- step 2

  async updateMetadata(auth: AuthContext, id: string, body: MetadataBody): Promise<void> {
    await this.db.tx(async (q) => {
      const s = await this.draft(auth, id, q);
      const limit = await this.abstractLimit(s.article_type, q);
      if (wordCount(body.abstract) > limit) {
        throw new BadRequestException({
          message: 'Validation failed',
          issues: [
            {
              path: 'abstract',
              message: `The abstract for this article type is limited to ${limit} words`,
            },
          ],
        });
      }
      await q.query('UPDATE submissions SET title = $2, abstract = $3, keywords = $4 WHERE id = $1', [
        s.id,
        body.title,
        body.abstract,
        body.keywords,
      ]);
      await q.query('DELETE FROM contributors WHERE submission_id = $1', [s.id]);
      for (const [index, c] of body.contributors.entries()) {
        // Linking to an account (by email or ORCID) is what lets COI checks
        // and the in-house flag see who the authors are.
        await q.query(
          `INSERT INTO contributors
             (submission_id, user_id, given_name, family_name, email, affiliation, country, orcid,
              is_corresponding, sort_order)
           VALUES ($1,
                   (SELECT id FROM users WHERE email = $5 OR orcid = $8 ORDER BY (email = $5) DESC LIMIT 1),
                   $2, $3, $4, $6, $7, $8, $9, $10)`,
          [s.id, c.given_name, c.family_name, c.email, c.email, c.affiliation, c.country, c.orcid, c.is_corresponding, index],
        );
      }
      await this.record(auth, s.id, 'submission.metadata_updated', { contributors: body.contributors.length }, q);
    });
  }

  // ------------------------------------------------------------- step 4

  async updateDeclarations(auth: AuthContext, id: string, body: DeclarationsBody): Promise<void> {
    await this.db.tx(async (q) => {
      const s = await this.draft(auth, id, q);
      await q.query(
        `UPDATE submissions SET cover_letter = $2, conflict_statement = $3, funding_statement = $4,
                data_statement = $5, ethics_approval = $6, biosafety_approval = $7, ai_disclosure = $8
          WHERE id = $1`,
        [s.id, ...DECLARATIONS.map((key) => body[key])],
      );
      await this.record(auth, s.id, 'submission.declarations_updated', {}, q);
    });
  }

  // ------------------------------------------------------------- step 5

  async submit(auth: AuthContext, id: string, body: SubmitBody): Promise<{ reference: string }> {
    const result = await this.db.tx(async (q) => {
      const s = await this.draft(auth, id, q, true);
      const missing = await this.missingItems(s, q);
      if (missing.length > 0) {
        throw new UnprocessableEntityException({ message: 'The submission is not complete', missing });
      }

      const { rows: counter } = await q.query<{ year: number; last_value: number }>(
        `INSERT INTO reference_counters (year, last_value)
         VALUES (extract(year FROM now() AT TIME ZONE '${JOURNAL_TIMEZONE}')::int, 1)
         ON CONFLICT (year) DO UPDATE SET last_value = reference_counters.last_value + 1
         RETURNING year, last_value`,
      );
      const reference = formatReference(counter[0]!.year, counter[0]!.last_value);
      const inHouse = await this.isInHouse(s.id, s.submitter_id, q);

      const { rows: round } = await q.query<{ id: string }>(
        `INSERT INTO submission_rounds (submission_id, round_number) VALUES ($1, 1) RETURNING id`,
        [s.id],
      );
      await q.query(
        'UPDATE submission_files SET round_id = $2 WHERE submission_id = $1 AND round_id IS NULL',
        [s.id, round[0]!.id],
      );
      await q.query(
        `UPDATE submissions
            SET stage = 'submitted', reference = $2, submitted_at = now(), is_in_house = $3, checklist = $4
          WHERE id = $1`,
        [s.id, reference, inHouse, JSON.stringify(body.checklist)],
      );
      await this.record(auth, s.id, 'submission.submitted', { reference, is_in_house: inHouse }, q);
      return { reference, submission: s };
    });

    const { reference, submission } = result;
    await this.notify.user(
      auth.user.id,
      'submission_confirmation',
      () => ({ reference, title: submission.title, link: this.notify.link(`/submissions/${submission.id}`) }),
      { submissionId: submission.id },
    );
    await this.notifyCoAuthors(submission, reference, auth.user.email);
    await this.notify.toEditors(submission.id, reference, 'New submission received', submission.title);
    return { reference };
  }

  // Lists what still blocks submission, in wizard order.
  async missingItems(s: SubmissionRow, q: Queryable = this.db): Promise<string[]> {
    const missing: string[] = [];
    if (!s.title || !s.abstract) missing.push('title and abstract');
    if (s.abstract && wordCount(s.abstract) > (await this.abstractLimit(s.article_type, q))) {
      missing.push('abstract within the word limit');
    }
    const contributors = await this.db.one<{ n: number }>(
      'SELECT count(*)::int AS n FROM contributors WHERE submission_id = $1',
      [s.id],
      q,
    );
    if (!contributors?.n) missing.push('at least one author');
    const { rows } = await q.query<{ kind: string }>(
      'SELECT DISTINCT kind FROM submission_files WHERE submission_id = $1',
      [s.id],
    );
    const kinds = new Set(rows.map((r) => r.kind));
    if (!kinds.has('manuscript_anonymised')) missing.push('anonymised manuscript');
    if (!kinds.has('title_page')) missing.push('title page');
    if (DECLARATIONS.some((key) => !s[key])) missing.push('declarations');
    return missing;
  }

  // In-house (F17): the submitter or any listed author holds an editorial role.
  private async isInHouse(submissionId: string, submitterId: string, q: Queryable): Promise<boolean> {
    const row = await this.db.one<{ in_house: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM user_roles r
          WHERE r.role = ANY($3::role_name[])
            AND (r.user_id = $2
                 OR r.user_id IN (SELECT u.id FROM contributors c
                                    JOIN users u ON u.id = c.user_id OR u.orcid = c.orcid OR u.email = c.email
                                   WHERE c.submission_id = $1))
       ) AS in_house`,
      [submissionId, submitterId, IN_HOUSE_ROLES],
      q,
    );
    return row?.in_house ?? false;
  }

  // COPE good practice: every listed author learns the paper was submitted,
  // which surfaces gift and ghost authorship early.
  private async notifyCoAuthors(s: SubmissionRow, reference: string, submitterEmail: string): Promise<void> {
    const { rows } = await this.db.query<ContributorView>(
      'SELECT * FROM contributors WHERE submission_id = $1 AND email <> $2 ORDER BY sort_order',
      [s.id, submitterEmail],
    );
    for (const c of rows) {
      await this.notify.email(
        c.email,
        'co_author_notice',
        { given_name: c.given_name, reference, title: s.title },
        { submissionId: s.id },
      );
    }
  }

  // ------------------------------------------------------------- reads

  async listMine(auth: AuthContext) {
    const { rows } = await this.db.query(
      `SELECT s.id, s.reference, s.title, s.stage, s.article_type, s.current_round,
              s.submitted_at, s.updated_at, sec.title AS section_title
         FROM submissions s JOIN sections sec ON sec.id = s.section_id
        WHERE s.submitter_id = $1
        ORDER BY s.created_at DESC`,
      [auth.user.id],
    );
    return rows;
  }

  async authorView(auth: AuthContext, id: string) {
    const s = await this.access.asSubmitter(auth, id);
    return this.views.build(s, await this.missingItems(s));
  }

  // ------------------------------------------------------------- helpers

  // From article_type_settings (editable in the admin portal); §2.4 default.
  private async abstractLimit(type: ArticleType, q: Queryable = this.db): Promise<number> {
    const row = await this.db.one<{ abstract_words: number }>(
      'SELECT abstract_words FROM article_type_settings WHERE article_type = $1',
      [type],
      q,
    );
    return row?.abstract_words ?? ABSTRACT_WORD_LIMITS[type];
  }

  private async draft(auth: AuthContext, id: string, q: Queryable, lock = false): Promise<SubmissionRow> {
    const s = await this.access.asSubmitter(auth, id, q, lock);
    this.access.assertWritable(s);
    if (s.stage !== 'incomplete') throw new ConflictException('This submission has already been submitted');
    return s;
  }

  private async assertSectionOpen(sectionId: number): Promise<void> {
    const section = await this.db.one<{ accepts_submissions: boolean }>(
      'SELECT accepts_submissions FROM sections WHERE id = $1',
      [sectionId],
    );
    if (!section) throw new BadRequestException('No such section');
    if (!section.accepts_submissions) throw new ConflictException('This section is not accepting submissions');
  }

  private record(auth: AuthContext, id: string, action: string, payload: Record<string, unknown>, q: Queryable) {
    return this.audit.record(
      {
        actorId: auth.user.id,
        actorRole: this.role(auth),
        action,
        subjectType: 'submission',
        subjectId: id,
        payload,
        meta: auth.meta,
      },
      q,
    );
  }
}
