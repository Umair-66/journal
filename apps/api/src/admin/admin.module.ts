import { Global, Module } from '@nestjs/common';
import { EditorialModule } from '../editorial/editorial.module';
import { IssuesService } from '../publishing/issues.service';
import { NoticesService } from '../publishing/notices.service';
import { PublicationService } from '../publishing/publication.service';
import { AdminAudit } from './admin-audit';
import { AdminAuditController } from './audit.admin';
import { AdminConfigController, AdminConfigService } from './config.admin';
import { AdminArticlesController, AdminIssuesController } from './publishing.admin';
import { AdminSubmissionsController, AdminSubmissionsService } from './submissions.admin';
import { AdminUsersController, AdminUsersService } from './users.admin';

// The admin portal (/admin): site_admin and journal_manager only, every
// action justified and audited. The publishing services live here too and are
// shared with Phase 3 production.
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
  ],
  providers: [
    AdminAudit,
    AdminUsersService,
    AdminSubmissionsService,
    AdminConfigService,
    PublicationService,
    IssuesService,
    NoticesService,
  ],
  exports: [AdminAudit, PublicationService, IssuesService, NoticesService],
})
export class AdminModule {}
