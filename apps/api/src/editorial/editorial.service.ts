import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import {
  POST_REVIEW_DECISIONS,
  type clearFileSchema,
  type decisionSchema,
  type deskRejectSchema,
  type noteSchema,
  type similaritySchema,
  type SubmissionStage,
} from '@jbi/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import {
  type AuthContext,
  editorialRole,
  editorSections,
  hasJournalWideEditorialRole,
} from '../auth/auth-context';
import { Database, type Queryable } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { TemplateService } from '../mail/template.service';
import { reviewerCommentsBlock } from '../mail/templates';
import { PublicationService } from '../publishing/publication.service';
import { SettingsService } from '../settings/settings.service';
import { AccessService, type SubmissionRow } from '../submissions/access.service';
import { FilesService, toFileView } from '../submissions/files.service';
import {
  assertCanAssignHandlingEditor,
  assertCanDecide,
  assertCanDeskReject,
  assertCanSendToReview,
} from '../workflow/gates';
import { ReviewersService } from './reviewers.service';

const QUEUE_STAGES: Record<string, SubmissionStage[]> = {
  screening: ['submitted', 'with_editor', 'screening'],
  review: ['under_review'],
  revision: ['revision_requested'],
  closed: ['desk_rejected', 'rejected', 'accepted', 'withdrawn'],
};

@Injectable()
export class EditorialService {
  constructor(
    private readonly db: Database,
    private readonly access: AccessService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
    private readonly templates: TemplateService,
    private readonly settings: SettingsService,
    private readonly publication: PublicationService,
    private readonly reviewers: ReviewersService,
  ) {}

  async thresholds(journalId: string, q?: Queryable) {
    return {
      total: await this.settings.number(journalId, 'similarity_total_max', 19, q),
      maxSource: await this.settings.number(journalId, 'similarity_source_max', 5, q),
    };
  }

  // ----------------------------------------------------------- queue

  // The screening queue (and its siblings): submissions in the editor's scope,
  // never ones they are an author of.
  async queue(auth: AuthContext, view = 'screening') {
    const stages = QUEUE_STAGES[view] ?? QUEUE_STAGES.screening!;
    const journalWide = hasJournalWideEditorialRole(auth);
    const { rows } = await this.db.query(
      `SELECT s.id, s.reference, s.title, s.stage, s.article_type, s.current_round, s.is_in_house,
              s.submitted_at, s.similarity_total, s.similarity_max_source,
              sec.title AS section_title,
              (SELECT count(*)::int FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
                WHERE a.submission_id = s.id AND r.round_number = s.current_round
                  AND a.status IN ('invited','accepted','in_progress','overdue')) AS open_reviews,
              (SELECT count(*)::int FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
                WHERE a.submission_id = s.id AND r.round_number = s.current_round
                  AND a.status = 'submitted') AS submitted_reviews
         FROM submissions s JOIN sections sec ON sec.id = s.section_id
        WHERE s.journal_id = $7 AND s.stage = ANY($1::submission_stage[])
          AND ($2 OR s.section_id = ANY($3::int[]) OR s.handling_editor_id = $4)
          AND s.submitter_id <> $4
          AND NOT EXISTS (SELECT 1 FROM contributors c WHERE c.submission_id = s.id
                           AND (c.user_id = $4 OR c.orcid = $5 OR c.email = $6))
        ORDER BY s.submitted_at`,
      [stages, journalWide, editorSections(auth), auth.user.id, auth.user.orcid, auth.user.email, auth.journalId],
    );
    return rows;
  }

  // ------------------------------------------------------- screening

  async recordSimilarity(auth: AuthContext, id: string, body: z.output<typeof similaritySchema>) {
    await this.db.tx(async (q) => {
      const s = await this.access.asEditor(auth, id, q, true);
      this.access.assertWritable(s);
      if (!['submitted', 'with_editor', 'screening', 'under_review'].includes(s.stage)) {
        throw new ConflictException(`Similarity cannot be recorded while the submission is ${s.stage}`);
      }
      await q.query(
        `UPDATE submissions
            SET similarity_total = $2, similarity_max_source = $3, similarity_checked_at = now(),
                stage = CASE WHEN stage IN ('submitted', 'with_editor') THEN 'screening'::submission_stage ELSE stage END
          WHERE id = $1 AND journal_id = $4`,
        [s.id, body.total, body.max_source, auth.journalId],
      );
      await this.record(auth, s.id, 'screening.similarity_recorded', { ...body, round: s.current_round }, q);
    });
  }

  async deskReject(auth: AuthContext, id: string, body: z.output<typeof deskRejectSchema>) {
    const s = await this.db.tx(async (q) => {
      const s = await this.access.asEditor(auth, id, q, true);
      this.access.assertWritable(s);
      assertCanDeskReject(s.stage);
      await q.query(
        `INSERT INTO editorial_decisions (journal_id, submission_id, round_id, decided_by, decision, letter_to_author)
         VALUES ($5, $1, (SELECT id FROM submission_rounds WHERE submission_id = $1 AND round_number = $2 AND journal_id = $5),
                 $3, 'desk_reject', $4)`,
        [s.id, s.current_round, auth.user.id, body.letter_to_author, auth.journalId],
      );
      await q.query(
        `UPDATE submissions SET stage = 'desk_rejected', closed_at = now(),
                first_decision_at = coalesce(first_decision_at, now())
          WHERE id = $1 AND journal_id = $2`,
        [s.id, auth.journalId],
      );
      await q.query(
        `UPDATE submission_rounds SET closed_at = now() WHERE submission_id = $1 AND round_number = $2 AND journal_id = $3`,
        [s.id, s.current_round, auth.journalId],
      );
      await this.record(auth, s.id, 'decision.desk_reject', {}, q);
      return s;
    });
    await this.sendLetter(s, body.letter_to_author);
  }

  async sendToReview(auth: AuthContext, id: string) {
    await this.db.tx(async (q) => {
      const s = await this.access.asEditor(auth, id, q, true);
      this.access.assertWritable(s);
      assertCanSendToReview({
        stage: s.stage,
        similarityTotal: s.similarity_total === null ? null : Number(s.similarity_total),
        similarityMaxSource: s.similarity_max_source === null ? null : Number(s.similarity_max_source),
        hasReleasableManuscript: await this.hasReleasableManuscript(s, q),
        thresholds: await this.thresholds(auth.journalId, q),
      });
      await q.query(
        `INSERT INTO editorial_decisions (journal_id, submission_id, round_id, decided_by, decision, letter_to_author)
         VALUES ($4, $1, (SELECT id FROM submission_rounds WHERE submission_id = $1 AND round_number = $2 AND journal_id = $4), $3,
                 'send_to_review', '')`,
        [s.id, s.current_round, auth.user.id, auth.journalId],
      );
      await q.query(
        `UPDATE submissions SET stage = 'under_review', handling_editor_id = coalesce(handling_editor_id, $2)
          WHERE id = $1 AND journal_id = $3`,
        [s.id, auth.user.id, auth.journalId],
      );
      await this.record(auth, s.id, 'decision.send_to_review', {}, q);
    });
  }

  private async hasReleasableManuscript(s: SubmissionRow, q: Queryable): Promise<boolean> {
    const row = await this.db.one(
      `SELECT 1 FROM submission_files f JOIN submission_rounds r ON r.id = f.round_id
        WHERE f.submission_id = $1 AND f.journal_id = $3 AND r.round_number = $2
          AND f.kind IN ('manuscript_anonymised', 'revision', 'revised_clean') AND f.metadata_scrubbed_at IS NOT NULL`,
      [s.id, s.current_round, s.journal_id],
      q,
    );
    return row !== undefined;
  }

  // An editor has checked a file the scrubber could not clear (comments,
  // tracked changes, a PDF or image) and releases it to reviewers.
  async clearFile(auth: AuthContext, id: string, fileId: string, body: z.output<typeof clearFileSchema>) {
    await this.db.tx(async (q) => {
      const s = await this.access.asEditor(auth, id, q);
      this.access.assertWritable(s);
      const file = await this.files.byPublicId(auth.journalId, s.id, fileId, q);
      if (file.kind === 'title_page') throw new ConflictException('The title page is never released to reviewers');
      if (file.metadata_scrubbed_at) throw new ConflictException('This file is already cleared');
      await q.query(
        `UPDATE submission_files
            SET metadata_scrubbed_at = now(),
                scrub_report = coalesce(scrub_report, '{}'::jsonb) || $2::jsonb
          WHERE id = $1 AND journal_id = $3`,
        [file.id, JSON.stringify({ cleared_by: auth.user.id, cleared_note: body.note, cleared_manually: true }), auth.journalId],
      );
      await this.record(auth, s.id, 'file.cleared_for_review', { file_id: fileId, kind: file.kind, note: body.note }, q);
    });
  }

  async fileUrl(auth: AuthContext, id: string, fileId: string) {
    const s = await this.access.asEditor(auth, id);
    return this.files.signedUrl(await this.files.byPublicId(auth.journalId, s.id, fileId));
  }

  // ------------------------------------------------ handling editor

  // Names the editor who handles the manuscript (Phase 1R): from submission
  // until a decision, an active editor of its section, the Editor-in-Chief or
  // a Journal Manager, who is not an author of it. A submission waiting for
  // screening moves to with_editor. The handling editor reaches it through
  // the editorial routes even from outside the section (D-125).
  async assignHandlingEditor(auth: AuthContext, id: string, editorId: string) {
    const { s, previous } = await this.db.tx(async (q) => {
      const s = await this.access.asEditor(auth, id, q, true);
      this.access.assertWritable(s);
      assertCanAssignHandlingEditor(s.stage);
      const editor = await this.db.one(
        `SELECT 1 FROM users u
          WHERE u.id = $1 AND u.is_active
            AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.journal_id = $3
                         AND (r.role IN ('editor_in_chief', 'journal_manager')
                              OR (r.role = 'section_editor' AND r.section_id = $2)))`,
        [editorId, s.section_id, auth.journalId],
        q,
      );
      if (!editor) {
        throw new UnprocessableEntityException('Choose an active editor of this section, the Editor-in-Chief or a Journal Manager');
      }
      const author = await this.db.one(
        `SELECT 1 FROM submissions s, users u
          WHERE s.id = $1 AND s.journal_id = $3 AND u.id = $2
            AND (s.submitter_id = u.id
                 OR EXISTS (SELECT 1 FROM contributors c WHERE c.submission_id = s.id
                             AND (c.user_id = u.id OR c.orcid = u.orcid OR c.email = u.email)))`,
        [s.id, editorId, auth.journalId],
        q,
      );
      if (author) throw new UnprocessableEntityException('That editor is an author of this submission');
      await q.query(
        `UPDATE submissions
            SET handling_editor_id = $2,
                stage = CASE WHEN stage = 'submitted' THEN 'with_editor'::submission_stage ELSE stage END
          WHERE id = $1 AND journal_id = $3`,
        [s.id, editorId, auth.journalId],
      );
      await this.record(
        auth,
        s.id,
        'submission.handling_editor_assigned',
        { editor_id: editorId, previous_editor_id: s.handling_editor_id },
        q,
      );
      return { s, previous: s.handling_editor_id };
    });
    if (editorId !== auth.user.id && editorId !== previous) {
      const link = await this.notify.link(auth.journalId, `/editorial/submissions/${s.id}`);
      await this.notify.user(
        auth.journalId,
        editorId,
        'editor_notice',
        () => ({
          reference: s.reference ?? '',
          event: 'You are the handling editor',
          detail: s.title,
          link,
        }),
        { submissionId: s.id },
      );
    }
  }

  // ------------------------------------------------------------ notes

  // An editor's note on the submission. Editors (and the HEC audit export)
  // see it; it is in no author or reviewer payload. Notes are kept even on a
  // frozen submission: they change nothing in the workflow.
  async addNote(auth: AuthContext, id: string, body: z.output<typeof noteSchema>): Promise<{ id: string }> {
    return this.db.tx(async (q) => {
      const s = await this.access.asEditor(auth, id, q);
      const { rows } = await q.query<{ public_id: string }>(
        'INSERT INTO submission_notes (journal_id, submission_id, author_id, body) VALUES ($4, $1, $2, $3) RETURNING public_id',
        [s.id, auth.user.id, body.body, auth.journalId],
      );
      await this.record(auth, s.id, 'note.added', { note_id: rows[0]!.public_id }, q);
      return { id: rows[0]!.public_id };
    });
  }

  async notes(journalId: string, submissionId: string) {
    const { rows } = await this.db.query(
      `SELECT n.public_id AS id, n.body, n.created_at, u.given_name || ' ' || u.family_name AS author
         FROM submission_notes n JOIN users u ON u.id = n.author_id
        WHERE n.submission_id = $1 AND n.journal_id = $2 ORDER BY n.created_at, n.id`,
      [submissionId, journalId],
    );
    return rows;
  }

  // ---------------------------------------------- review attachments

  // Sends a reviewer's attachment on to the author, with the comments, once
  // the report is in. It must be free of identifying properties first: a
  // clean scrub, or an editor's clearance (clearFile).
  async forwardAttachment(auth: AuthContext, assignmentId: string) {
    await this.db.tx(async (q) => {
      const a = await this.reviewers.assignmentForEditor(auth, assignmentId, q);
      if (!a.attachment_file_id) throw new NotFoundException('This review has no attachment');
      if (a.status !== 'submitted') throw new ConflictException('The report has not been submitted');
      if (a.attachment_forwarded_at) throw new ConflictException('The attachment has already been forwarded');
      const file = await this.files.byId(auth.journalId, a.attachment_file_id, q);
      if (!file.metadata_scrubbed_at) {
        throw new UnprocessableEntityException(
          'The attachment may still carry the reviewer’s name (comments, tracked changes or PDF properties). Check it and clear it first.',
        );
      }
      await q.query('UPDATE review_assignments SET attachment_forwarded_at = now() WHERE id = $1 AND journal_id = $2', [
        a.id,
        auth.journalId,
      ]);
      await this.record(auth, a.submission_id, 'review.attachment_forwarded', { assignment_id: a.public_id, file_id: file.public_id }, q);
    });
  }

  // ------------------------------------------------------- decision

  // Accept, minor or major revision, or reject, after peer review. Gated on two
  // reports in the current round (and, to accept, a similarity check made in
  // this round). Open invitations in the round are withdrawn.
  async decide(auth: AuthContext, id: string, body: z.output<typeof decisionSchema>) {
    const s = await this.db.tx(async (q) => {
      const s = await this.access.asEditor(auth, id, q, true);
      this.access.assertWritable(s);
      const round = await this.db.one<{ id: string; opened_at: Date; reports: number }>(
        `SELECT r.id, r.opened_at,
                (SELECT count(*)::int FROM review_assignments a
                  WHERE a.round_id = r.id AND a.status = 'submitted') AS reports
           FROM submission_rounds r WHERE r.submission_id = $1 AND r.round_number = $2 AND r.journal_id = $3`,
        [s.id, s.current_round, auth.journalId],
        q,
      );
      assertCanDecide({
        stage: s.stage,
        decision: body.decision,
        submittedReports: round?.reports ?? 0,
        similarityCheckedThisRound:
          s.similarity_checked_at !== null && round !== undefined && s.similarity_checked_at >= round.opened_at,
        similarityTotal: s.similarity_total === null ? null : Number(s.similarity_total),
        similarityMaxSource: s.similarity_max_source === null ? null : Number(s.similarity_max_source),
        thresholds: await this.thresholds(auth.journalId, q),
        requiredReports: await this.settings.number(auth.journalId, 'required_reports', 2, q),
      });
      // HEC: in-house articles at most 10% of the year's acceptances.
      if (body.decision === 'accept' && s.is_in_house) {
        await this.publication.assertInHouseCap(auth.journalId, await this.publication.journalYear(q), q);
      }

      await q.query(
        `INSERT INTO editorial_decisions (journal_id, submission_id, round_id, decided_by, decision, letter_to_author, internal_note)
         VALUES ($7, $1, $2, $3, $4, $5, $6)`,
        [s.id, round!.id, auth.user.id, body.decision, body.letter_to_author, body.internal_note ?? null, auth.journalId],
      );
      const stage = {
        accept: 'accepted',
        minor_revision: 'revision_requested',
        major_revision: 'revision_requested',
        reject: 'rejected',
      }[body.decision];
      await q.query(
        `UPDATE submissions
            SET stage = $2::submission_stage,
                first_decision_at = coalesce(first_decision_at, now()),
                accepted_at = CASE WHEN $2 = 'accepted' THEN now() ELSE accepted_at END,
                closed_at = CASE WHEN $2 = 'rejected' THEN now() ELSE closed_at END
          WHERE id = $1 AND journal_id = $3`,
        [s.id, stage, auth.journalId],
      );
      await q.query('UPDATE submission_rounds SET closed_at = now() WHERE id = $1 AND journal_id = $2', [round!.id, auth.journalId]);
      const withdrawn = await q.query(
        `UPDATE review_assignments SET status = 'cancelled', closed_reason = 'Decision made before this review was submitted'
          WHERE round_id = $1 AND journal_id = $2 AND status IN ('invited', 'accepted', 'in_progress', 'overdue')`,
        [round!.id, auth.journalId],
      );
      await this.record(
        auth,
        s.id,
        `decision.${body.decision}`,
        { round: s.current_round, reports: round!.reports, open_reviews_withdrawn: withdrawn.rowCount ?? 0 },
        q,
      );
      return s;
    });
    await this.sendLetter(s, body.letter_to_author);
  }

  // ---------------------------------------------------- editor view

  // Editors see both sides: authors and reviewers. Never sent to anyone else.
  async view(auth: AuthContext, id: string) {
    return this.viewRow(await this.access.asEditor(auth, id));
  }

  // The full editor view of a submission row, without the access check: the
  // admin portal reaches it through its own guard.
  async viewRow(s: SubmissionRow) {
    const [section, contributors, files, rounds, assignments, decisions, audit, notes, handlingEditor] = await Promise.all([
      this.db.one('SELECT id, title FROM sections WHERE id = $1 AND journal_id = $2', [s.section_id, s.journal_id]),
      this.db.query(
        `SELECT given_name, family_name, email, affiliation, country, orcid, is_corresponding
           FROM contributors WHERE submission_id = $1 AND journal_id = $2 ORDER BY sort_order`,
        [s.id, s.journal_id],
      ),
      this.files.list(s.journal_id, s.id),
      this.db.query(
        `SELECT round_number, opened_at, closed_at FROM submission_rounds
          WHERE submission_id = $1 AND journal_id = $2 ORDER BY round_number`,
        [s.id, s.journal_id],
      ),
      this.db.query(
        `SELECT a.public_id AS id, r.round_number, a.status, a.invited_at, a.responded_at, a.response_due,
                a.review_due, a.completed_at, a.decline_reason, a.closed_reason, a.reminders_sent,
                a.last_reminder_at, a.escalated_at,
                u.id AS reviewer_id, u.given_name, u.family_name, u.email, u.affiliation, u.country,
                rep.originality, rep.design_soundness, rep.statistics, rep.conclusions, rep.clarity,
                rep.recommendation, rep.author_comments, rep.editor_comments, rep.conflict_declared,
                rep.conflict_detail, rep.submitted_at AS report_submitted_at,
                af.public_id AS attachment_id, af.metadata_scrubbed_at IS NOT NULL AS attachment_cleared,
                a.attachment_forwarded_at
           FROM review_assignments a
           JOIN submission_rounds r ON r.id = a.round_id
           JOIN users u ON u.id = a.reviewer_id
           LEFT JOIN review_reports rep ON rep.assignment_id = a.id
           LEFT JOIN submission_files af ON af.id = a.attachment_file_id
          WHERE a.submission_id = $1 AND a.journal_id = $2
          ORDER BY r.round_number, a.invited_at, a.id`,
        [s.id, s.journal_id],
      ),
      this.db.query(
        `SELECT r.round_number, d.decision, d.letter_to_author, d.internal_note, d.decided_at,
                u.given_name || ' ' || u.family_name AS decided_by
           FROM editorial_decisions d
           JOIN submission_rounds r ON r.id = d.round_id
           JOIN users u ON u.id = d.decided_by
          WHERE d.submission_id = $1 AND d.journal_id = $2 ORDER BY d.decided_at`,
        [s.id, s.journal_id],
      ),
      this.auditTrail(s.journal_id, s.id),
      this.notes(s.journal_id, s.id),
      s.handling_editor_id
        ? this.db.one<{ id: string; name: string }>(
            `SELECT id, given_name || ' ' || family_name AS name FROM users WHERE id = $1`,
            [s.handling_editor_id],
          )
        : Promise.resolve(undefined),
    ]);

    const submitter = await this.db.one<{ given_name: string }>('SELECT given_name FROM users WHERE id = $1', [
      s.submitter_id,
    ]);
    const letterVars = {
      given_name: submitter?.given_name ?? 'Author',
      title: s.title,
      reference: s.reference ?? '',
      reviewer_comments: reviewerCommentsBlock(
        (assignments.rows as { round_number: number; author_comments: string | null }[])
          .filter((a) => a.round_number === s.current_round && a.author_comments)
          .map((a) => a.author_comments!),
      ),
    };

    return {
      id: s.id,
      reference: s.reference,
      stage: s.stage,
      section,
      article_type: s.article_type,
      subtopic: s.subtopic,
      title: s.title,
      abstract: s.abstract,
      keywords: s.keywords,
      current_round: s.current_round,
      submitted_at: s.submitted_at,
      first_decision_at: s.first_decision_at,
      handling_editor: handlingEditor ?? null,
      withdrawn_at: s.withdrawn_at,
      withdrawal_reason: s.withdrawal_reason,
      is_in_house: s.is_in_house,
      similarity: {
        total: s.similarity_total === null ? null : Number(s.similarity_total),
        max_source: s.similarity_max_source === null ? null : Number(s.similarity_max_source),
        checked_at: s.similarity_checked_at,
      },
      contributors: contributors.rows,
      declarations: {
        cover_letter: s.cover_letter,
        conflict_statement: s.conflict_statement,
        funding_statement: s.funding_statement,
        data_statement: s.data_statement,
        ethics_approval: s.ethics_approval,
        biosafety_approval: s.biosafety_approval,
        ai_disclosure: s.ai_disclosure,
      },
      files: files.map((f) => ({ ...toFileView(f), scrub_report: f.scrub_report })),
      rounds: rounds.rows,
      assignments: assignments.rows,
      decisions: decisions.rows,
      audit,
      notes,
      frozen: s.frozen_at !== null,
      frozen_reason: s.frozen_reason,
      publication_blocked: s.publication_blocked_at !== null,
      misconduct_flagged: s.misconduct_flagged_at !== null,
      misconduct_note: s.misconduct_note,
      templates: {
        desk_reject: await this.templates.letter(s.journal_id, 'letter_desk_reject', letterVars),
        decisions: Object.fromEntries(
          await Promise.all(
            POST_REVIEW_DECISIONS.map(async (decision) => [
              decision,
              await this.templates.letter(s.journal_id, `letter_${decision}`, letterVars),
            ]),
          ),
        ),
      },
    };
  }

  async auditTrail(journalId: string, submissionId: string) {
    const { rows } = await this.db.query(
      `SELECT e.occurred_at, e.action, e.actor_role, e.payload,
              coalesce(u.given_name || ' ' || u.family_name, 'system') AS actor
         FROM audit_events e LEFT JOIN users u ON u.id = e.actor_id
        WHERE e.journal_id = $2 AND e.subject_type = 'submission' AND e.subject_id = $1
        ORDER BY e.id`,
      [submissionId, journalId],
    );
    return rows;
  }

  // ---------------------------------------------------------- helpers

  async sendLetter(s: SubmissionRow, letter: string): Promise<void> {
    const link = await this.notify.link(s.journal_id, `/submissions/${s.id}`);
    await this.notify.user(
      s.journal_id,
      s.submitter_id,
      'decision_letter',
      () => ({ reference: s.reference ?? '', title: s.title, letter, link }),
      { submissionId: s.id },
    );
  }

  record(auth: AuthContext, id: string, action: string, payload: Record<string, unknown>, q: Queryable) {
    return this.audit.record(
      {
        journalId: auth.journalId,
        actorId: auth.user.id,
        actorRole: editorialRole(auth),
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
