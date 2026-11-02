import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { REVIEW_PERIOD_DAYS, type respondToInvitationSchema, type reviewReportSchema } from '@jbi/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import type { AuthContext } from '../auth/auth-context';
import { Database, type Queryable } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { SettingsService } from '../settings/settings.service';
import type { AssignmentRow } from '../editorial/reviewers.service';
import type { SubmissionRow } from '../submissions/access.service';
import { AccessService } from '../submissions/access.service';
import { FilesService, type UploadedFile } from '../submissions/files.service';
import {
  REVIEW_IN_PROGRESS,
  REVIEWER_CAN_DOWNLOAD,
  releasableFiles,
  type ReportSource,
  toReviewerView,
  type ReviewerAssignmentView,
} from './reviewer-view';

@Injectable()
export class ReviewerService {
  constructor(
    private readonly db: Database,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
    private readonly settings: SettingsService,
    private readonly access: AccessService,
  ) {}

  // Reviewer guard: a reviewer reaches only assignments made to them (403),
  // and only on the assignment's own journal (404 elsewhere).
  async own(auth: AuthContext, publicId: string, q: Queryable = this.db, lock = false): Promise<AssignmentRow> {
    const a = await this.db.one<AssignmentRow>(
      `SELECT a.*, r.round_number FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
        WHERE a.public_id = $1 AND a.journal_id = $2${lock ? ' FOR UPDATE OF a' : ''}`,
      [publicId, auth.journalId],
      q,
    );
    if (!a) throw new NotFoundException('No such review');
    if (a.reviewer_id !== auth.user.id) throw new ForbiddenException('This review is not assigned to you');
    return a;
  }

  private async assertWritable(a: AssignmentRow, q: Queryable): Promise<void> {
    const s = await this.db.one<{ frozen_at: Date | null; frozen_reason: string | null }>(
      'SELECT frozen_at, frozen_reason FROM submissions WHERE id = $1 AND journal_id = $2',
      [a.submission_id, a.journal_id],
      q,
    );
    if (s) this.access.assertWritable(s);
  }

  async list(auth: AuthContext) {
    const { rows } = await this.db.query(
      `SELECT a.public_id AS id, a.status, r.round_number, a.invited_at, a.response_due, a.review_due,
              a.completed_at, s.title
         FROM review_assignments a
         JOIN submission_rounds r ON r.id = a.round_id
         JOIN submissions s ON s.id = a.submission_id
        WHERE a.reviewer_id = $1 AND a.journal_id = $2
        ORDER BY a.invited_at DESC`,
      [auth.user.id, auth.journalId],
    );
    return rows;
  }

  async view(auth: AuthContext, publicId: string): Promise<ReviewerAssignmentView> {
    const a = await this.own(auth, publicId);
    return this.buildView(a);
  }

  async buildView(a: AssignmentRow): Promise<ReviewerAssignmentView> {
    const s = await this.db.one<SubmissionRow & { section_title: string }>(
      `SELECT s.*, sec.title AS section_title FROM submissions s JOIN sections sec ON sec.id = s.section_id
        WHERE s.id = $1 AND s.journal_id = $2`,
      [a.submission_id, a.journal_id],
    );
    const report = await this.db.one<ReportSource>(
      `SELECT originality, design_soundness, statistics, conclusions, clarity, recommendation,
              author_comments, editor_comments, conflict_declared, conflict_detail, submitted_at
         FROM review_reports WHERE assignment_id = $1 AND journal_id = $2`,
      [a.id, a.journal_id],
    );
    const attachment = a.attachment_file_id ? await this.files.byId(a.journal_id, a.attachment_file_id) : null;
    return toReviewerView({
      assignment: a,
      submission: s!,
      sectionTitle: s!.section_title,
      files: await this.files.list(a.journal_id, a.submission_id),
      report: report ?? null,
      attachment,
    });
  }

  // One attachment with the report, while the review is in progress. It goes
  // to the editors; the author sees it only if an editor forwards it.
  async uploadAttachment(auth: AuthContext, publicId: string, file: UploadedFile | undefined) {
    await this.db.tx(async (q) => {
      const a = await this.own(auth, publicId, q, true);
      await this.assertWritable(a, q);
      if (!REVIEW_IN_PROGRESS.includes(a.status)) {
        throw new ConflictException('An attachment can be added while you are writing the review');
      }
      if (a.attachment_file_id) throw new ConflictException('Remove the current attachment before adding another');
      const row = await this.files.uploadReviewAttachment(auth, a, file, q);
      await q.query('UPDATE review_assignments SET attachment_file_id = $2 WHERE id = $1 AND journal_id = $3', [
        a.id,
        row.id,
        auth.journalId,
      ]);
    });
  }

  // Before the report is submitted the attachment is not part of the record
  // and may be taken back.
  async removeAttachment(auth: AuthContext, publicId: string) {
    await this.db.tx(async (q) => {
      const a = await this.own(auth, publicId, q, true);
      await this.assertWritable(a, q);
      if (!a.attachment_file_id) throw new NotFoundException('There is no attachment');
      if (!REVIEW_IN_PROGRESS.includes(a.status)) throw new ConflictException('The report is submitted; the attachment is part of it');
      const file = await this.files.byId(auth.journalId, a.attachment_file_id, q);
      await q.query('UPDATE review_assignments SET attachment_file_id = NULL WHERE id = $1 AND journal_id = $2', [a.id, auth.journalId]);
      await q.query('DELETE FROM submission_files WHERE id = $1 AND journal_id = $2', [file.id, auth.journalId]);
      await this.audit.record(
        {
          journalId: auth.journalId,
          actorId: auth.user.id,
          actorRole: 'reviewer',
          action: 'review.attachment_removed',
          subjectType: 'submission',
          subjectId: a.submission_id,
          payload: { assignment_id: a.public_id, file_id: file.public_id },
          meta: auth.meta,
        },
        q,
      );
    });
  }

  async respond(auth: AuthContext, publicId: string, body: z.output<typeof respondToInvitationSchema>) {
    const a = await this.db.tx(async (q) => {
      const a = await this.own(auth, publicId, q, true);
      await this.assertWritable(a, q);
      if (a.status !== 'invited') throw new ConflictException(`This invitation is ${a.status}`);
      if (body.accept) {
        await q.query(
          `UPDATE review_assignments
              SET status = 'accepted', responded_at = now(), review_due = now() + make_interval(days => $2),
                  reminders_sent = 0, last_reminder_at = NULL, escalated_at = NULL
            WHERE id = $1 AND journal_id = $3`,
          [a.id, await this.settings.number(auth.journalId, 'review_period_days', REVIEW_PERIOD_DAYS, q), auth.journalId],
        );
      } else {
        await q.query(
          `UPDATE review_assignments SET status = 'declined', responded_at = now(), decline_reason = $2
            WHERE id = $1 AND journal_id = $3`,
          [a.id, body.decline_reason ?? null, auth.journalId],
        );
      }
      await this.audit.record(
        {
          journalId: auth.journalId,
          actorId: auth.user.id,
          actorRole: 'reviewer',
          action: body.accept ? 'review.accepted' : 'review.declined',
          subjectType: 'submission',
          subjectId: a.submission_id,
          payload: { assignment_id: a.public_id, ...(body.accept ? {} : { reason: body.decline_reason }) },
          meta: auth.meta,
        },
        q,
      );
      return a;
    });
    await this.tellEditor(a, body.accept ? 'Reviewer accepted the invitation' : 'Reviewer declined the invitation', body.decline_reason);
  }

  // The review form. Author-visible and editor-only comments are separate
  // columns; only author_comments ever reaches an author-facing payload.
  async submitReport(auth: AuthContext, publicId: string, body: z.output<typeof reviewReportSchema>) {
    const a = await this.db.tx(async (q) => {
      const a = await this.own(auth, publicId, q, true);
      await this.assertWritable(a, q);
      if (!REVIEW_IN_PROGRESS.includes(a.status)) {
        throw new ConflictException(
          a.status === 'submitted' ? 'Your report has already been submitted' : `This review is ${a.status}`,
        );
      }
      const stage = await this.db.one<{ stage: string }>(
        'SELECT stage FROM submissions WHERE id = $1 AND journal_id = $2',
        [a.submission_id, auth.journalId],
        q,
      );
      if (stage?.stage !== 'under_review') throw new ConflictException('The manuscript is no longer under review');
      await q.query(
        `INSERT INTO review_reports
           (journal_id, assignment_id, author_comments, editor_comments, originality, design_soundness, statistics,
            conclusions, clarity, recommendation, conflict_declared, conflict_detail)
         VALUES ($12, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          a.id,
          body.author_comments,
          body.editor_comments ?? null,
          body.originality,
          body.design_soundness,
          body.statistics,
          body.conclusions,
          body.clarity,
          body.recommendation,
          body.conflict_declared,
          body.conflict_detail ?? null,
          auth.journalId,
        ],
      );
      await q.query(`UPDATE review_assignments SET status = 'submitted', completed_at = now() WHERE id = $1 AND journal_id = $2`, [
        a.id,
        auth.journalId,
      ]);
      await this.audit.record(
        {
          journalId: auth.journalId,
          actorId: auth.user.id,
          actorRole: 'reviewer',
          action: 'review.submitted',
          subjectType: 'submission',
          subjectId: a.submission_id,
          payload: {
            assignment_id: a.public_id,
            round: a.round_number,
            recommendation: body.recommendation,
            conflict_declared: body.conflict_declared,
          },
          meta: auth.meta,
        },
        q,
      );
      return a;
    });
    await this.tellEditor(a, 'Review report submitted', `Recommendation: ${body.recommendation.replace(/_/g, ' ')}`);
  }

  // Signed URL for a releasable file. Refused (403) for anything the reviewer
  // view would not list: title page, unscrubbed files, files from a later
  // round or not yet attached to a round, or before the invitation is accepted.
  async fileUrl(auth: AuthContext, publicId: string, filePublicId: string) {
    const a = await this.own(auth, publicId);
    if (!REVIEWER_CAN_DOWNLOAD.includes(a.status)) {
      throw new ForbiddenException('Files are available once you have accepted the invitation');
    }
    const all = await this.files.list(auth.journalId, a.submission_id);
    const file = releasableFiles(all, a.round_number).find((f) => f.public_id === filePublicId);
    if (!file) throw new ForbiddenException('This file is not available to reviewers');
    if (a.status === 'accepted') {
      await this.db.query(
        `UPDATE review_assignments SET status = 'in_progress' WHERE id = $1 AND journal_id = $2 AND status = 'accepted'`,
        [a.id, auth.journalId],
      );
    }
    const row = all.find((f) => f.public_id === filePublicId)!;
    await this.audit.record({
      journalId: auth.journalId,
      actorId: auth.user.id,
      actorRole: 'reviewer',
      action: 'file.downloaded_by_reviewer',
      subjectType: 'submission',
      subjectId: a.submission_id,
      payload: { assignment_id: a.public_id, file_id: filePublicId },
      meta: auth.meta,
    });
    return this.files.signedUrl(row, file.name);
  }

  async tellEditor(a: AssignmentRow, event: string, detail?: string): Promise<void> {
    const s = await this.db.one<{ reference: string }>('SELECT reference FROM submissions WHERE id = $1 AND journal_id = $2', [
      a.submission_id,
      a.journal_id,
    ]);
    const link = await this.notify.link(a.journal_id, `/editorial/submissions/${a.submission_id}`);
    await this.notify.user(
      a.journal_id,
      a.assigned_by,
      'editor_notice',
      () => ({
        reference: s?.reference ?? '',
        event,
        detail: detail ?? '',
        link,
      }),
      { submissionId: a.submission_id, assignmentId: a.id },
    );
  }
}
