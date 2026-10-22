import { Global, Module } from '@nestjs/common';
import { AccessService } from './access.service';
import { FilesService } from './files.service';
import { SubmissionsController } from './submissions.controller';
import { SubmissionsService } from './submissions.service';
import { AuthorViewService } from './views/author-view';

@Global()
@Module({
  controllers: [SubmissionsController],
  providers: [AccessService, FilesService, SubmissionsService, AuthorViewService],
  exports: [AccessService, FilesService, SubmissionsService],
})
export class SubmissionsModule {}
