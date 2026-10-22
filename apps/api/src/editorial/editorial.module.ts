import { Module } from '@nestjs/common';
import { ReviewerController } from '../reviewer/reviewer.controller';
import { ReviewerService } from '../reviewer/reviewer.service';
import { EditorialController } from './editorial.controller';
import { EditorialService } from './editorial.service';
import { ReviewersService } from './reviewers.service';

@Module({
  controllers: [EditorialController, ReviewerController],
  providers: [EditorialService, ReviewersService, ReviewerService],
  exports: [EditorialService, ReviewersService, ReviewerService],
})
export class EditorialModule {}
