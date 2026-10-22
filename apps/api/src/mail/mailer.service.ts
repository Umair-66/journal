import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import nodemailer, { type SendMailOptions } from 'nodemailer';
import type { ApiEnv } from '@agriome/shared';
import { API_ENV } from '../config';
import { Database } from '../db/database';

export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

// The subset of a nodemailer transporter the mailer uses. Tests substitute a
// capturing implementation.
export interface MailTransport {
  sendMail(message: SendMailOptions): Promise<{ messageId?: string }>;
}

export interface OutboundMail {
  template: string;
  to: string;
  subject: string;
  text: string;
  submissionId?: string | null;
  assignmentId?: string | null;
}

// Every message leaves from MAIL_FROM (noreply@agriome.org) and carries no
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

  // Never throws: a mail failure is recorded in email_log, not surfaced to
  // the user whose action triggered it.
  async send(mail: OutboundMail): Promise<void> {
    const { rows } = await this.db.query<{ id: string }>(
      `INSERT INTO email_log (template, to_email, subject, submission_id, assignment_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [mail.template, mail.to, mail.subject, mail.submissionId ?? null, mail.assignmentId ?? null],
    );
    const logId = rows[0]!.id;

    try {
      const info = await this.transport.sendMail({
        from: { name: 'Agriome', address: this.env.MAIL_FROM },
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
      });
      await this.db.query(
        `UPDATE email_log SET status = 'sent', sent_at = now(), provider_id = $2 WHERE id = $1`,
        [logId, info.messageId ?? null],
      );
    } catch (error) {
      const message = (error as Error).message;
      this.logger.error(`mail ${mail.template} to ${mail.to} failed: ${message}`);
      await this.db.query(`UPDATE email_log SET status = 'failed', error = $2 WHERE id = $1`, [
        logId,
        message,
      ]);
    }
  }
}

@Global()
@Module({
  providers: [
    {
      provide: MAIL_TRANSPORT,
      inject: [API_ENV],
      useFactory: (env: ApiEnv): MailTransport =>
        nodemailer.createTransport({
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
          secure: env.SMTP_SECURE,
          auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
        }),
    },
    MailerService,
  ],
  exports: [MailerService],
})
export class MailModule {}
