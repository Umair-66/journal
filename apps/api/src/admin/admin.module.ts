import { Global, Module } from '@nestjs/common';
import { EditorialModule } from '../editorial/editorial.module';
import { AdminAudit } from './admin-audit';
import { AdminAuditController } from './audit.admin';
import { AdminConfigController, AdminConfigService } from './config.admin';
import { AdminArticlesController, AdminIssuesController } from './publishing.admin';
import { AdminAnnouncementsController, AdminBoardController, AdminMessagesController, AdminSiteService } from './site.admin';
import { AdminSubmissionsController, AdminSubmissionsService } from './submissions.admin';
import { AdminUsersController, AdminUsersService } from './users.admin';

// The admin portal (/admin): site_admin and journal_manager only, every
// action justified and audited.
@Global()
@Module({
  imports: [EditorialModule],
  controllers: [
    AdminUsersController,
    AdminSubmissionsController,
    AdminArticlesController,
    AdminIssuesController,
    AdminConfigController,
    AdminAuditController,
    AdminBoardController,
    AdminAnnouncementsController,
    AdminMessagesController,
  ],
  providers: [
    AdminAudit,
    AdminUsersService,
    AdminSubmissionsService,
    AdminConfigService,
    AdminSiteService,
  ],
  exports: [AdminAudit],
})
export class AdminModule {}
