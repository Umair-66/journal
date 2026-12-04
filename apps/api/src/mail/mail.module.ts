import { Global, Module } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type SMTPPool from 'nodemailer/lib/smtp-pool';
import type { ApiEnv } from '@jbi/shared';
import { API_ENV } from '../config';
import { MAIL_TRANSPORT, MailerService, type MailTransport } from './mailer.service';
import { NotifyService } from './notify.service';
import { TemplateService } from './template.service';

export const SMTP_POOL_CONNECTIONS = 3;

// The SMTP relay, from SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER and
// SMTP_PASSWORD (or SMTP_PASS):
//   Mailpit (development)   localhost:1025, no TLS, no login
//   Brevo                   smtp-relay.brevo.com, port 587, or 2525 where 587
//                           is blocked (Render's free tier blocks 25, 465 and
//                           587), STARTTLS; login and SMTP key from Brevo
//   any relay on 465        SMTP_SECURE=true (TLS from the first byte)
// In production a connection that does not start in TLS must upgrade with
// STARTTLS before the login is sent, or the message is not sent at all.
//
// A pool of a few long-lived connections, with messages queued behind them.
// One connection per message (the default) opened ~150 at once under the
// 50-user load test and the server stopped greeting, so mail was lost
// (Phase 5, finding H-2). Providers also throttle bursts of new connections.
export function smtpOptions(env: ApiEnv): SMTPPool.Options {
  return {
    pool: true,
    maxConnections: SMTP_POOL_CONNECTIONS,
    maxMessages: 100,
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    requireTLS: env.NODE_ENV === 'production' && !env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
  };
}

@Global()
@Module({
  providers: [
    {
      provide: MAIL_TRANSPORT,
      inject: [API_ENV],
      useFactory: (env: ApiEnv): MailTransport => nodemailer.createTransport(smtpOptions(env)),
    },
    MailerService,
    NotifyService,
    TemplateService,
  ],
  exports: [MailerService, NotifyService, TemplateService],
})
export class MailModule {}
