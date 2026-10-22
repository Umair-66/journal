import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { Database } from '../db/database';
import type { AssignmentRow } from '../editorial/reviewers.service';
import { NotifyService } from '../mail/notify.service';
import * as templates from '../mail/templates';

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
  ) {}

  // Idempotent: safe to run at any frequency. `now` is a parameter so tests
  // can move the clock.
  async run(now: Date = new Date()): Promise<ReminderRunResult> {
    const result: ReminderRunResult = { reminders: 0, escalations: 0, markedOverdue: 0 };
    const { rows } = await this.db.query<Row>(
      `SELECT a.*, r.round_number, s.title, s.reference
         FROM review_assignments a
         JOIN submission_rounds r ON r.id = a.round_id
         JOIN submissions s ON s.id = a.submission_id
        WHERE a.status IN ('invited', 'accepted', 'in_progress', 'overdue')
          AND s.stage = 'under_review'`,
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
    const link = this.notify.link(`/reviews/${a.public_id}`);
    const respondBy = a.response_due.toUTCString();

    if (now.getTime() > due && a.reminders_sent < 2) {
      await this.remind(a, now, 2, 'invitation_overdue', (u) =>
        templates.invitationReminder({ givenName: u.given_name, title: a.title, respondBy, link, overdue: true }),
      );
      result.reminders++;
    } else if (
      now.getTime() <= due &&
      due - now.getTime() <= REMINDER_SCHEDULE.invitationBeforeDays * DAY &&
      a.reminders_sent === 0
    ) {
      await this.remind(a, now, 1, 'invitation_before_due', (u) =>
        templates.invitationReminder({ givenName: u.given_name, title: a.title, respondBy, link, overdue: false }),
      );
      result.reminders++;
    }

    if (!a.escalated_at && now.getTime() > due + REMINDER_SCHEDULE.invitationEscalateAfterDays * DAY) {
      await this.escalate(a, now, 'Reviewer has not responded to the invitation', `The response was due ${respondBy}. Consider marking the reviewer unresponsive and inviting a replacement.`);
      result.escalations++;
    }
  }

  private async review(a: Row, now: Date, result: ReminderRunResult) {
    const due = a.review_due.getTime();
    const link = this.notify.link(`/reviews/${a.public_id}`);
    const dueDate = a.review_due.toUTCString();

    if (now.getTime() > due) {
      if (a.status !== 'overdue') {
        await this.db.query(`UPDATE review_assignments SET status = 'overdue' WHERE id = $1`, [a.id]);
        await this.system(a, 'review.overdue', {});
        result.markedOverdue++;
      }
      if (a.reminders_sent < 2) {
        await this.remind(a, now, 2, 'review_overdue', (u) =>
          templates.reviewReminder({ givenName: u.given_name, title: a.title, dueDate, link, overdue: true }),
        );
        result.reminders++;
      }
    } else if (due - now.getTime() <= REMINDER_SCHEDULE.reviewBeforeDays * DAY && a.reminders_sent === 0) {
      await this.remind(a, now, 1, 'review_before_due', (u) =>
        templates.reviewReminder({ givenName: u.given_name, title: a.title, dueDate, link, overdue: false }),
      );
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
    kind: string,
    render: (u: { given_name: string; email: string }) => templates.Rendered,
  ) {
    await this.db.query(
      'UPDATE review_assignments SET reminders_sent = $2, last_reminder_at = $3 WHERE id = $1',
      [a.id, count, now],
    );
    await this.system(a, 'review.reminder_sent', { kind });
    await this.notify.toUser(a.reviewer_id, `reminder_${kind}`, render, {
      submissionId: a.submission_id,
      assignmentId: a.id,
    });
  }

  // Escalation goes to the editor who made the assignment, the section's
  // editors and the EiC.
  private async escalate(a: Row, now: Date, event: string, detail: string) {
    await this.db.query('UPDATE review_assignments SET escalated_at = $2 WHERE id = $1', [a.id, now]);
    await this.system(a, 'review.escalated', { event });
    const recipients = new Map<string, string>();
    for (const e of await this.notify.editorsOf(a.submission_id)) recipients.set(e.email, e.given_name);
    const assigner = await this.db.one<{ email: string; given_name: string }>(
      'SELECT email, given_name FROM users WHERE id = $1',
      [a.assigned_by],
    );
    if (assigner) recipients.set(assigner.email, assigner.given_name);
    for (const email of recipients.keys()) {
      await this.notify.toEmail(
        email,
        'review_escalation',
        templates.editorNotice({
          reference: a.reference,
          event,
          detail,
          link: this.notify.link(`/editorial/submissions/${a.submission_id}`),
        }),
        { submissionId: a.submission_id, assignmentId: a.id },
      );
    }
  }

  private system(a: Row, action: string, payload: Record<string, unknown>) {
    return this.audit.record({
      actorId: null,
      action,
      subjectType: 'submission',
      subjectId: a.submission_id,
      payload: { assignment_id: a.public_id, ...payload },
    });
  }
}
