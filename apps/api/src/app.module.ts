import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.service';
import { AuthModule } from './auth/auth.module';
import { ConfigModule } from './config';
import { DatabaseModule } from './db/database';
import { HealthController } from './health/health.controller';
import { MailModule } from './mail/mailer.service';
import { SectionsController } from './sections/sections.controller';
import { StorageModule } from './storage/storage.service';

@Module({
  imports: [ConfigModule, DatabaseModule, AuditModule, MailModule, StorageModule, AuthModule],
  controllers: [HealthController, SectionsController],
})
export class AppModule {}
