import { Module } from '@nestjs/common';
import { AdminModule } from './admin/admin.module';
import { AuditModule } from './audit/audit.service';
import { AuthModule } from './auth/auth.module';
import { ComplianceModule } from './compliance/compliance.module';
import { RateLimitModule } from './common/rate-limit';
import { ConfigModule } from './config';
import { DatabaseModule } from './db/database';
import { DepositsModule } from './deposits/deposits.module';
import { EditorialModule } from './editorial/editorial.module';
import { HealthController } from './health/health.controller';
import { JobsModule } from './jobs/jobs.module';
import { JournalModule } from './journal/journal.module';
import { MailModule } from './mail/mail.module';
import { OaiModule } from './oai/oai.module';
import { BillingModule } from './platform/billing.module';
import { PublicModule } from './public/public.module';
import { PublishingModule } from './publishing/publishing.module';
import { SectionsController } from './sections/sections.controller';
import { SettingsModule } from './settings/settings.service';
import { StorageModule } from './storage/storage.service';
import { UploadsModule } from './storage/uploads';
import { SubmissionsModule } from './submissions/submissions.module';
import { TenancyModule } from './tenancy/tenancy';

@Module({
  imports: [
    ConfigModule,
    RateLimitModule,
    DatabaseModule,
    TenancyModule,
    SettingsModule,
    AuditModule,
    MailModule,
    StorageModule,
    UploadsModule,
    AuthModule,
    SubmissionsModule,
    EditorialModule,
    JobsModule,
    PublicModule,
    PublishingModule,
    DepositsModule,
    ComplianceModule,
    AdminModule,
    JournalModule,
    OaiModule,
    BillingModule,
  ],
  controllers: [HealthController, SectionsController],
})
export class AppModule {}
