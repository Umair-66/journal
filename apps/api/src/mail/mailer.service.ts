import { Inject, Injectable, Logger } from '@nestjs/common';
import type { SendMailOptions } from 'nodemailer';
import type { ApiEnv } from '@jbi/shared';
import { API_ENV } from '../config';
import { Database } from '../db/database';

export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

// The subset of a nodemailer transporter the mailer uses. Tests substitute a
// capturing implementation.
export interface MailTransport {
  sendMail(message: SendMailOptions): Promise<{ messageId?: string }>;
}

// Delivery attempts and the first wait between them (then x4).
export const MAIL_ATTEMPTS = 3;
export const MAIL_BACKOFF_MS = Number(process.env.MAIL_BACKOFF_MS ?? 1000);

const TRANSIENT_CODES = new Set(['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE']);

// Worth trying again: the connection failed, or the server answered 4xx
// (try later). A 5xx refusal of the message is final.
export function transient(error: unknown): boolean {
  const e = error as { code?: string; responseCode?: number; message?: string };
  if (e.code && TRANSIENT_CODES.has(e.code)) return true;
  if (typeof e.responseCode === 'number') return e.responseCode >= 400 && e.responseCode < 500;
  return /greeting never received|timed? ?out|connection (closed|refused|reset)/i.test(e.message ?? '');
}

// A journal's own From address (setting mail_from), when it is a plain
// address; the platform's MAIL_FROM otherwise.
export function fromAddress(setting: unknown, fallback: string): string {
  return typeof setting === 'string' && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(setting) ? setting : fallback;
}

export interface OutboundMail {
  template: string;
  to: string;
  subject: string;
  text: string;
  submissionId?: string | null;
  assignmentId?: string | null;
}

// Every message leaves from the journal's mail_from setting, else MAIL_FROM
// (noreply@jbi.example), under the journal's name (Phase 9), and carries no
// Reply-To, Sender or CC. A reply-to exposing an editor or reviewer would break
// double-blind review (REQUIREMENTS.md §4).
@Injectable()
export class MailerService {
  private readonly logger = new Logger(MailerService.name);

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
    private readonly db: Database,
  ) {}

  // A connection-level failure (no greeting, refused, reset, timed out) is
  // retried with backoff; a refusal by the server for this message (a bad
  // address, say) is not. Phase 5, finding H-2.
  private async deliver(message: SendMailOptions): Promise<{ messageId?: string }> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.transport.sendMail(message);
      } catch (error) {
        if (attempt >= MAIL_ATTEMPTS || !transient(error)) throw error;
        this.logger.warn(`mail to ${String(message.to)}: ${(error as Error).message}; attempt ${attempt + 1} of ${MAIL_ATTEMPTS}`);
        await new Promise((r) => setTimeout(r, MAIL_BACKOFF_MS * 4 ** (attempt - 1)));
      }
    }
  }

  // Never throws: a mail failure is recorded in email_log, not surfaced to
  // the user whose action triggered it.
  async send(journalId: string, mail: OutboundMail): Promise<void> {
    const { rows } = await this.db.query<{ id: string; name: string; mail_from: unknown }>(
      `INSERT INTO email_log (journal_id, template, to_email, subject, submission_id, assignment_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, (SELECT name FROM journals WHERE id = $1) AS name,
                 (SELECT value FROM journal_settings WHERE journal_id = $1 AND key = 'mail_from') AS mail_from`,
      [journalId, mail.template, mail.to, mail.subject, mail.submissionId ?? null, mail.assignmentId ?? null],
    );
    const logId = rows[0]!.id;
    const from = fromAddress(rows[0]!.mail_from, this.env.MAIL_FROM);

    try {
      const info = await this.deliver({
        from: { name: rows[0]!.name, address: from },
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
      });
      await this.db.query(
        `UPDATE email_log SET status = 'sent', sent_at = now(), provider_id = $2 WHERE id = $1 AND journal_id = $3`,
        [logId, info.messageId ?? null, journalId],
      );
    } catch (error) {
      const message = (error as Error).message;
      this.logger.error(`mail ${mail.template} to ${mail.to} failed: ${message}`);
      await this.db.query(`UPDATE email_log SET status = 'failed', error = $2 WHERE id = $1 AND journal_id = $3`, [
        logId,
        message,
        journalId,
      ]);
    }
  }
}
