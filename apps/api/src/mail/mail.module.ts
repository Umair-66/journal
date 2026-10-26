import { Global, Module } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { ApiEnv } from '@agriome/shared';
import { API_ENV } from '../config';
import { MAIL_TRANSPORT, MailerService, type MailTransport } from './mailer.service';
import { NotifyService } from './notify.service';
import { TemplateService } from './template.service';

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
    NotifyService,
    TemplateService,
  ],
  exports: [MailerService, NotifyService, TemplateService],
})
export class MailModule {}
