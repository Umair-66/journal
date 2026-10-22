import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.service';
import { AuthModule } from './auth/auth.module';
import { ConfigModule } from './config';
import { DatabaseModule } from './db/database';
import { EditorialModule } from './editorial/editorial.module';
import { HealthController } from './health/health.controller';
import { JobsModule } from './jobs/jobs.module';
import { MailModule } from './mail/mail.module';
import { SectionsController } from './sections/sections.controller';
import { StorageModule } from './storage/storage.service';
import { SubmissionsModule } from './submissions/submissions.module';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    AuditModule,
    MailModule,
    StorageModule,
    AuthModule,
    SubmissionsModule,
    EditorialModule,
    JobsModule,
  ],
  controllers: [HealthController, SectionsController],
})
export class AppModule {}
