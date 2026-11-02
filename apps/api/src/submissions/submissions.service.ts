import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ABSTRACT_WORD_LIMITS,
  checklistFor,
  wordCount,
  type ArticleType,
  formatReference,
  IN_HOUSE_ROLES,
  type ContributorView,
  type declarationsSchema,
  type metadataSchema,
  type submissionTypeSchema,
  type submitSchema,
  type withdrawSchema,
} from '@jbi/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { actingRole, type AuthContext } from '../auth/auth-context';
import { Database, type Queryable } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { SettingsService } from '../settings/settings.service';
import { assertCanWithdraw } from '../workflow/gates';
import { AccessService, type SubmissionRow } from './access.service';
import { FilesService } from './files.service';
import { AuthorViewService } from './views/author-view';
import { JournalsService } from '../tenancy/tenancy';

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
    private readonly settings: SettingsService,
    private readonly files: FilesService,
    private readonly journals: JournalsService,
  ) {}

  private role(auth: AuthContext) {
    return actingRole(auth, ['author']);
  }

  // ------------------------------------------------------------- step 1

  // An admin can close the journal to new submissions (submissions_open,
  // Phase 1R). Revisions and work already under way carry on.
  private async assertSubmissionsOpen(journalId: string): Promise<void> {
    if (!(await this.settings.flag(journalId, 'submissions_open', true))) {
      throw new ForbiddenException({ code: 'submissions_closed', message: 'Online submission is closed at the moment.' });
    }
  }

  async create(auth: AuthContext, body: TypeBody): Promise<{ id: string }> {
    await this.assertSubmissionsOpen(auth.journalId);
    await this.assertSectionOpen(auth.journalId, body.section_id, body.subtopic);
    return this.db.tx(async (q) => {
      const { rows } = await q.query<{ id: string }>(
        `INSERT INTO submissions (journal_id, section_id, article_type, subtopic, title, abstract, submitter_id)
         VALUES ($5, $1, $2, $3, '', '', $4) RETURNING id`,
        [body.section_id, body.article_type, body.subtopic, auth.user.id, auth.journalId],
      );
      const id = rows[0]!.id;
      await this.audit.record(
        {
          journalId: auth.journalId,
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
    await this.assertSectionOpen(auth.journalId, body.section_id, body.subtopic);
    await this.db.tx(async (q) => {
      const s = await this.draft(auth, id, q);
      await q.query('UPDATE submissions SET section_id = $2, article_type = $3, subtopic = $4 WHERE id = $1 AND journal_id = $5', [
        s.id,
        body.section_id,
        body.article_type,
        body.subtopic,
        auth.journalId,
      ]);
      await this.record(auth, s.id, 'submission.type_updated', { ...body }, q);
    });
  }

  // ------------------------------------------------------------- step 2

  async updateMetadata(auth: AuthContext, id: string, body: MetadataBody): Promise<void> {
    await this.db.tx(async (q) => {
      const s = await this.draft(auth, id, q);
      const limit = await this.abstractLimit(auth.journalId, s.article_type, q);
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
      await q.query('UPDATE submissions SET title = $2, abstract = $3, keywords = $4 WHERE id = $1 AND journal_id = $5', [
        s.id,
        body.title,
        body.abstract,
        body.keywords,
        auth.journalId,
      ]);
      await q.query('DELETE FROM contributors WHERE submission_id = $1 AND journal_id = $2', [s.id, auth.journalId]);
      for (const [index, c] of body.contributors.entries()) {
        // Linking to an account (by email or ORCID) is what lets COI checks
        // and the in-house flag see who the authors are.
        await q.query(
          `INSERT INTO contributors
             (journal_id, submission_id, user_id, given_name, family_name, email, affiliation, country, orcid,
              is_corresponding, sort_order)
           VALUES ($11, $1,
                   (SELECT id FROM users WHERE email = $5 OR orcid = $8 ORDER BY (email = $5) DESC LIMIT 1),
                   $2, $3, $4, $6, $7, $8, $9, $10)`,
          [s.id, c.given_name, c.family_name, c.email, c.email, c.affiliation, c.country, c.orcid, c.is_corresponding, index, auth.journalId],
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
          WHERE id = $1 AND journal_id = $9`,
        [s.id, ...DECLARATIONS.map((key) => body[key]), auth.journalId],
      );
      await this.record(auth, s.id, 'submission.declarations_updated', {}, q);
    });
  }

  // ------------------------------------------------------------- step 5

  async submit(auth: AuthContext, id: string, body: SubmitBody): Promise<{ reference: string }> {
    await this.assertSubmissionsOpen(auth.journalId);
    const journal = await this.journals.byId(auth.journalId);
    const result = await this.db.tx(async (q) => {
      const s = await this.draft(auth, id, q, true);
      const checklist = await this.confirmedChecklist(auth.journalId, body.checklist, q);
      const missing = await this.missingItems(s, q);
      if (missing.length > 0) {
        throw new UnprocessableEntityException({ message: 'The submission is not complete', missing });
      }

      const { rows: counter } = await q.query<{ year: number; last_value: number }>(
        `INSERT INTO reference_counters (journal_id, year, last_value)
         VALUES ($1, extract(year FROM now() AT TIME ZONE '${JOURNAL_TIMEZONE}')::int, 1)
         ON CONFLICT (journal_id, year) DO UPDATE SET last_value = reference_counters.last_value + 1
         RETURNING year, last_value`,
        [auth.journalId],
      );
      const reference = formatReference(journal.short_code, counter[0]!.year, counter[0]!.last_value);
      const inHouse = await this.isInHouse(auth.journalId, s.id, s.submitter_id, q);

      const { rows: round } = await q.query<{ id: string }>(
        `INSERT INTO submission_rounds (journal_id, submission_id, round_number) VALUES ($2, $1, 1) RETURNING id`,
        [s.id, auth.journalId],
      );
      await q.query(
        'UPDATE submission_files SET round_id = $2 WHERE submission_id = $1 AND round_id IS NULL AND journal_id = $3',
        [s.id, round[0]!.id, auth.journalId],
      );
      await q.query(
        `UPDATE submissions
            SET stage = 'submitted', reference = $2, submitted_at = now(), is_in_house = $3, checklist = $4
          WHERE id = $1 AND journal_id = $5`,
        [s.id, reference, inHouse, JSON.stringify(checklist), auth.journalId],
      );
      await this.record(auth, s.id, 'submission.submitted', { reference, is_in_house: inHouse }, q);
      return { reference, submission: s };
    });

    const { reference, submission } = result;
    const link = this.journals.link(journal, `/submissions/${submission.id}`);
    await this.notify.user(
      auth.journalId,
      auth.user.id,
      'submission_confirmation',
      () => ({ reference, title: submission.title, link }),
      { submissionId: submission.id },
    );
    await this.notifyCoAuthors(auth.journalId, submission, reference, auth.user.email);
    await this.notify.toEditors(auth.journalId, submission.id, reference, 'New submission received', submission.title);
    return { reference };
  }

  // Every item the journal's review model requires must be ticked (400
  // otherwise, like any validation failure). What is stored is what was
  // required and confirmed.
  private async confirmedChecklist(journalId: string, ticks: Record<string, boolean>, q: Queryable): Promise<Record<string, true>> {
    const items = checklistFor(await this.settings.reviewModel(journalId, q));
    const unticked = items.filter((i) => ticks[i.key] !== true);
    if (unticked.length > 0) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: unticked.map((i) => ({ path: `checklist.${i.key}`, message: 'Every checklist item must be confirmed' })),
      });
    }
    return Object.fromEntries(items.map((i) => [i.key, true as const]));
  }

  // ---------------------------------------------------------- withdraw

  // The author withdraws before a final decision (assertCanWithdraw). Open
  // review invitations are cancelled and their reviewers told; the editors
  // are told why.
  async withdraw(auth: AuthContext, id: string, body: z.output<typeof withdrawSchema>): Promise<void> {
    const { s, cancelled } = await this.db.tx(async (q) => {
      const s = await this.access.asSubmitter(auth, id, q, true);
      this.access.assertWritable(s);
      assertCanWithdraw(s.stage);
      await q.query(
        `UPDATE submissions SET stage = 'withdrawn', withdrawn_at = now(), withdrawal_reason = $2, closed_at = now()
          WHERE id = $1 AND journal_id = $3`,
        [s.id, body.reason, auth.journalId],
      );
      const { rows: cancelled } = await q.query<{ id: string; reviewer_id: string }>(
        `UPDATE review_assignments SET status = 'cancelled', closed_reason = 'The author withdrew the manuscript'
          WHERE submission_id = $1 AND journal_id = $2 AND status IN ('invited', 'accepted', 'in_progress', 'overdue')
          RETURNING id, reviewer_id`,
        [s.id, auth.journalId],
      );
      await this.record(
        auth,
        s.id,
        'submission.withdrawn',
        { reason: body.reason, from_stage: s.stage, reviews_cancelled: cancelled.length },
        q,
      );
      return { s, cancelled };
    });
    for (const a of cancelled) {
      await this.notify.user(auth.journalId, a.reviewer_id, 'review_cancelled', () => ({}), { submissionId: s.id, assignmentId: a.id });
    }
    await this.notify.toEditors(auth.journalId, s.id, s.reference ?? '', 'Withdrawn by the author', body.reason);
  }

  // Lists what still blocks submission, in wizard order.
  async missingItems(s: SubmissionRow, q: Queryable = this.db): Promise<string[]> {
    const missing: string[] = [];
    if (!s.title || !s.abstract) missing.push('title and abstract');
    if (s.abstract && wordCount(s.abstract) > (await this.abstractLimit(s.journal_id, s.article_type, q))) {
      missing.push('abstract within the word limit');
    }
    const contributors = await this.db.one<{ n: number }>(
      'SELECT count(*)::int AS n FROM contributors WHERE submission_id = $1 AND journal_id = $2',
      [s.id, s.journal_id],
      q,
    );
    if (!contributors?.n) missing.push('at least one author');
    const { rows } = await q.query<{ kind: string }>(
      'SELECT DISTINCT kind FROM submission_files WHERE submission_id = $1 AND journal_id = $2',
      [s.id, s.journal_id],
    );
    const kinds = new Set(rows.map((r) => r.kind));
    if (!kinds.has('manuscript_anonymised')) missing.push('anonymised manuscript');
    if (!kinds.has('title_page')) missing.push('title page');
    if (DECLARATIONS.some((key) => !s[key])) missing.push('declarations');
    return missing;
  }

  // In-house (F17): the submitter or any listed author holds an editorial
  // role on this journal. An editor of another journal on the platform is an
  // outside author here.
  private async isInHouse(journalId: string, submissionId: string, submitterId: string, q: Queryable): Promise<boolean> {
    const row = await this.db.one<{ in_house: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM user_roles r
          WHERE r.role = ANY($3::role_name[]) AND r.journal_id = $4
            AND (r.user_id = $2
                 OR r.user_id IN (SELECT u.id FROM contributors c
                                    JOIN users u ON u.id = c.user_id OR u.orcid = c.orcid OR u.email = c.email
                                   WHERE c.submission_id = $1 AND c.journal_id = $4))
       ) AS in_house`,
      [submissionId, submitterId, IN_HOUSE_ROLES, journalId],
      q,
    );
    return row?.in_house ?? false;
  }

  // COPE good practice: every listed author learns the paper was submitted,
  // which surfaces gift and ghost authorship early.
  private async notifyCoAuthors(journalId: string, s: SubmissionRow, reference: string, submitterEmail: string): Promise<void> {
    const { rows } = await this.db.query<ContributorView>(
      'SELECT * FROM contributors WHERE submission_id = $1 AND email <> $2 AND journal_id = $3 ORDER BY sort_order',
      [s.id, submitterEmail, journalId],
    );
    for (const c of rows) {
      await this.notify.email(
        journalId,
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
        WHERE s.submitter_id = $1 AND s.journal_id = $2
          -- an admin who entered an article by hand is not its author
          AND NOT EXISTS (SELECT 1 FROM articles m WHERE m.submission_id = s.id AND m.entered_manually)
        ORDER BY s.created_at DESC`,
      [auth.user.id, auth.journalId],
    );
    return rows;
  }

  async authorView(auth: AuthContext, id: string) {
    const s = await this.access.asSubmitter(auth, id);
    return this.views.build(s, await this.missingItems(s));
  }

  // A signed link to one of the author's files. A reviewer's attachment only
  // once released to the author, and under its neutral name (403 otherwise).
  async authorFileUrl(auth: AuthContext, id: string, fileId: string) {
    const s = await this.access.asSubmitter(auth, id);
    const file = await this.files.byPublicId(auth.journalId, s.id, fileId);
    if (file.kind !== 'review_attachment') return this.files.signedUrl(file);
    const released = (await this.views.releasedAttachments(auth.journalId, s.id)).find((a) => a.public_id === fileId);
    if (!released) throw new ForbiddenException('This file is not available to you');
    return this.files.signedUrl(file, released.name);
  }

  // ------------------------------------------------------------- helpers

  // From article_type_settings (editable in the admin portal); §2.4 default.
  private async abstractLimit(journalId: string, type: ArticleType, q: Queryable = this.db): Promise<number> {
    const row = await this.db.one<{ abstract_words: number }>(
      'SELECT abstract_words FROM article_type_settings WHERE article_type = $1 AND journal_id = $2',
      [type, journalId],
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

  // The section must be open, and the sub-topic one of its own: required
  // when it lists any, refused when it lists none.
  // A section of another journal is no section here.
  private async assertSectionOpen(journalId: string, sectionId: number, subtopic: string | null): Promise<void> {
    const section = await this.db.one<{ accepts_submissions: boolean; subtopics: string[] }>(
      'SELECT accepts_submissions, subtopics FROM sections WHERE id = $1 AND journal_id = $2',
      [sectionId, journalId],
    );
    if (!section) throw new BadRequestException('No such section');
    if (!section.accepts_submissions) throw new ConflictException('This section is not accepting submissions');
    const invalid = (message: string) =>
      new BadRequestException({ message: 'Validation failed', issues: [{ path: 'subtopic', message }] });
    if (section.subtopics.length === 0 && subtopic !== null) throw invalid('This section has no sub-topics');
    if (section.subtopics.length > 0 && (subtopic === null || !section.subtopics.includes(subtopic))) {
      throw invalid('Choose one of the section’s sub-topics');
    }
  }

  private record(auth: AuthContext, id: string, action: string, payload: Record<string, unknown>, q: Queryable) {
    return this.audit.record(
      {
        journalId: auth.journalId,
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
