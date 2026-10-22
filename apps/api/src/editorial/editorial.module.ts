import { Module } from '@nestjs/common';
import { ReviewerController } from '../reviewer/reviewer.controller';
import { ReviewerService } from '../reviewer/reviewer.service';
import { AuditExportService } from './audit-export.service';
import { EditorialController } from './editorial.controller';
import { EditorialService } from './editorial.service';
import { ReviewersService } from './reviewers.service';
import { RevisionController, RevisionService } from './revision.service';

@Module({
  controllers: [EditorialController, ReviewerController, RevisionController],
  providers: [EditorialService, ReviewersService, ReviewerService, RevisionService, AuditExportService],
  exports: [EditorialService, ReviewersService, ReviewerService],
})
export class EditorialModule {}
