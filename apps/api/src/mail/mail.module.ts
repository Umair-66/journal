import { Global, Module } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { ApiEnv } from '@jbi/shared';
import { API_ENV } from '../config';
import { MAIL_TRANSPORT, MailerService, type MailTransport } from './mailer.service';

export const SMTP_POOL_CONNECTIONS = 3;
import { NotifyService } from './notify.service';
import { TemplateService } from './template.service';

@Global()
@Module({
  providers: [
    {
      provide: MAIL_TRANSPORT,
      inject: [API_ENV],
      // A pool of a few long-lived connections, with messages queued behind
      // them. One connection per message (the default) opened ~150 at once
      // under the 50-user load test and the server stopped greeting, so mail
      // was lost (Phase 5, finding H-2). Providers also throttle bursts of
      // new connections.
      useFactory: (env: ApiEnv): MailTransport =>
        nodemailer.createTransport({
          pool: true,
          maxConnections: SMTP_POOL_CONNECTIONS,
          maxMessages: 100,
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
          secure: env.SMTP_SECURE,
          auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
        }),
    },
    MailerService,
    NotifyService,
    TemplateService,
  ],
  exports: [MailerService, NotifyService, TemplateService],
})
export class MailModule {}
