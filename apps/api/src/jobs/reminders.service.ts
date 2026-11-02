import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Database } from '../db/database';
import type { AssignmentRow } from '../editorial/reviewers.service';
import { NotifyService } from '../mail/notify.service';
import type { TemplateKey, TemplateVars } from '../mail/templates';
import { JournalsService } from '../tenancy/tenancy';

const DAY = 24 * 60 * 60 * 1000;

// Schedule, relative to the due dates:
//   invitation:  reminder 2 days before response_due; overdue reminder after it;
//                escalate to the editors 3 days after it.
//   review:      reminder 3 days before review_due; overdue reminder (and status
//                'overdue') after it; escalate 7 days after it.
// reminders_sent counts within the current phase (reset on acceptance), so each
// message is sent once however often the job runs.
export const REMINDER_SCHEDULE = {
  invitationBeforeDays: 2,
  invitationEscalateAfterDays: 3,
  reviewBeforeDays: 3,
  reviewEscalateAfterDays: 7,
} as const;

interface Row extends AssignmentRow {
  title: string;
  reference: string;
}

export interface ReminderRunResult {
  reminders: number;
  escalations: number;
  markedOverdue: number;
}

@Injectable()
export class RemindersService {
  private readonly logger = new Logger(RemindersService.name);

  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
    private readonly journals: JournalsService,
  ) {}

  // Every open journal in turn (the scheduler's entry point).
  async runAll(now: Date = new Date()): Promise<ReminderRunResult> {
    const total: ReminderRunResult = { reminders: 0, escalations: 0, markedOverdue: 0 };
    for (const journalId of await this.journals.openJournalIds()) {
      const r = await this.run(journalId, now);
      total.reminders += r.reminders;
      total.escalations += r.escalations;
      total.markedOverdue += r.markedOverdue;
    }
    return total;
  }

  // One journal. Idempotent: safe to run at any frequency. `now` is a
  // parameter so tests can move the clock.
  async run(journalId: string, now: Date = new Date()): Promise<ReminderRunResult> {
    const result: ReminderRunResult = { reminders: 0, escalations: 0, markedOverdue: 0 };
    const { rows } = await this.db.query<Row>(
      `SELECT a.*, r.round_number, s.title, s.reference
         FROM review_assignments a
         JOIN submission_rounds r ON r.id = a.round_id
         JOIN submissions s ON s.id = a.submission_id
        WHERE a.journal_id = $1
          AND a.status IN ('invited', 'accepted', 'in_progress', 'overdue')
          AND s.stage = 'under_review'
          AND s.frozen_at IS NULL`,
      [journalId],
    );

    for (const a of rows) {
      if (a.status === 'invited') await this.invitation(a, now, result);
      else await this.review(a, now, result);
    }
    if (result.reminders || result.escalations) {
      this.logger.log(`reminders: ${result.reminders}, escalations: ${result.escalations}, overdue: ${result.markedOverdue}`);
    }
    return result;
  }

  private async invitation(a: Row, now: Date, result: ReminderRunResult) {
    const due = a.response_due.getTime();
    const link = await this.notify.link(a.journal_id, `/reviews/${a.public_id}`);
    const respondBy = a.response_due.toUTCString();

    if (now.getTime() > due && a.reminders_sent < 2) {
      await this.remind(a, now, 2, 'invitation_overdue', { title: a.title, respond_by: respondBy, link });
      result.reminders++;
    } else if (
      now.getTime() <= due &&
      due - now.getTime() <= REMINDER_SCHEDULE.invitationBeforeDays * DAY &&
      a.reminders_sent === 0
    ) {
      await this.remind(a, now, 1, 'invitation_reminder', { title: a.title, respond_by: respondBy, link });
      result.reminders++;
    }

    if (!a.escalated_at && now.getTime() > due + REMINDER_SCHEDULE.invitationEscalateAfterDays * DAY) {
      await this.escalate(a, now, 'Reviewer has not responded to the invitation', `The response was due ${respondBy}. Consider marking the reviewer unresponsive and inviting a replacement.`);
      result.escalations++;
    }
  }

  private async review(a: Row, now: Date, result: ReminderRunResult) {
    const due = a.review_due.getTime();
    const link = await this.notify.link(a.journal_id, `/reviews/${a.public_id}`);
    const dueDate = a.review_due.toUTCString();

    if (now.getTime() > due) {
      if (a.status !== 'overdue') {
        await this.db.query(`UPDATE review_assignments SET status = 'overdue' WHERE id = $1 AND journal_id = $2`, [a.id, a.journal_id]);
        await this.system(a, 'review.overdue', {});
        result.markedOverdue++;
      }
      if (a.reminders_sent < 2) {
        await this.remind(a, now, 2, 'review_overdue', { title: a.title, due_date: dueDate, link });
        result.reminders++;
      }
    } else if (due - now.getTime() <= REMINDER_SCHEDULE.reviewBeforeDays * DAY && a.reminders_sent === 0) {
      await this.remind(a, now, 1, 'review_reminder', { title: a.title, due_date: dueDate, link });
      result.reminders++;
    }

    if (!a.escalated_at && now.getTime() > due + REMINDER_SCHEDULE.reviewEscalateAfterDays * DAY) {
      await this.escalate(a, now, 'Review is more than a week overdue', `The report was due ${dueDate}. Consider cancelling the assignment and inviting a replacement.`);
      result.escalations++;
    }
  }

  private async remind(
    a: Row,
    now: Date,
    count: number,
    kind: TemplateKey,
    vars: TemplateVars,
  ) {
    await this.db.query(
      'UPDATE review_assignments SET reminders_sent = $2, last_reminder_at = $3 WHERE id = $1 AND journal_id = $4',
      [a.id, count, now, a.journal_id],
    );
    await this.system(a, 'review.reminder_sent', { kind });
    await this.notify.user(a.journal_id, a.reviewer_id, kind, () => vars, {
      submissionId: a.submission_id,
      assignmentId: a.id,
    });
  }

  // Escalation goes to the editor who made the assignment, the section's
  // editors and the EiC.
  private async escalate(a: Row, now: Date, event: string, detail: string) {
    await this.db.query('UPDATE review_assignments SET escalated_at = $2 WHERE id = $1 AND journal_id = $3', [a.id, now, a.journal_id]);
    await this.system(a, 'review.escalated', { event });
    const recipients = new Map<string, string>();
    for (const e of await this.notify.editorsOf(a.journal_id, a.submission_id)) recipients.set(e.email, e.given_name);
    const assigner = await this.db.one<{ email: string; given_name: string }>(
      'SELECT email, given_name FROM users WHERE id = $1',
      [a.assigned_by],
    );
    if (assigner) recipients.set(assigner.email, assigner.given_name);
    const link = await this.notify.link(a.journal_id, `/editorial/submissions/${a.submission_id}`);
    for (const email of recipients.keys()) {
      await this.notify.email(
        a.journal_id,
        email,
        'editor_notice',
        { reference: a.reference, event, detail, link },
        { submissionId: a.submission_id, assignmentId: a.id },
      );
    }
  }

  private system(a: Row, action: string, payload: Record<string, unknown>) {
    return this.audit.record({
      journalId: a.journal_id,
      actorId: null,
      action,
      subjectType: 'submission',
      subjectId: a.submission_id,
      payload: { assignment_id: a.public_id, ...payload },
    });
  }
}
