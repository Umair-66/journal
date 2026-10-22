import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  assignReviewerSchema,
  clearFileSchema,
  closeAssignmentSchema,
  deskRejectSchema,
  EDITORIAL_ROLES,
  reviewerSearchSchema,
  similaritySchema,
} from '@agriome/shared';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { EditorialService } from './editorial.service';
import { ReviewersService } from './reviewers.service';

const uuid = new ParseUUIDPipe({ version: '4' });

// Editorial routes: EiC, Journal Manager and section editors (with MFA). The
// section guard (AccessService.asEditor) narrows a section editor to their
// own sections and refuses anyone who is an author of the submission (403).
@Controller('editorial')
@Roles(...EDITORIAL_ROLES)
export class EditorialController {
  constructor(
    private readonly editorial: EditorialService,
    private readonly reviewers: ReviewersService,
  ) {}

  @Get('queue')
  queue(@Auth() auth: AuthContext, @Query('view') view?: string) {
    return this.editorial.queue(auth, view);
  }

  @Get('submissions/:id')
  view(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.editorial.view(auth, id);
  }

  @Put('submissions/:id/similarity')
  @HttpCode(204)
  similarity(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(similaritySchema)) body: z.output<typeof similaritySchema>,
  ) {
    return this.editorial.recordSimilarity(auth, id, body);
  }

  @Post('submissions/:id/desk-reject')
  @HttpCode(204)
  deskReject(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(deskRejectSchema)) body: z.output<typeof deskRejectSchema>,
  ) {
    return this.editorial.deskReject(auth, id, body);
  }

  @Post('submissions/:id/send-to-review')
  @HttpCode(204)
  sendToReview(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.editorial.sendToReview(auth, id);
  }

  @Get('submissions/:id/files/:fileId/url')
  fileUrl(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Param('fileId', uuid) fileId: string) {
    return this.editorial.fileUrl(auth, id, fileId);
  }

  @Post('submissions/:id/files/:fileId/clear')
  @HttpCode(204)
  clearFile(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Param('fileId', uuid) fileId: string,
    @Body(new ZodPipe(clearFileSchema)) body: z.output<typeof clearFileSchema>,
  ) {
    return this.editorial.clearFile(auth, id, fileId, body);
  }

  @Get('submissions/:id/reviewers')
  searchReviewers(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Query(new ZodPipe(reviewerSearchSchema)) query: z.output<typeof reviewerSearchSchema>,
  ) {
    return this.reviewers.search(auth, id, query);
  }

  @Post('submissions/:id/assignments')
  invite(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(assignReviewerSchema)) body: z.output<typeof assignReviewerSchema>,
  ) {
    return this.reviewers.invite(auth, id, body.reviewer_id);
  }

  @Post('assignments/:assignmentId/cancel')
  @HttpCode(204)
  cancel(
    @Auth() auth: AuthContext,
    @Param('assignmentId', uuid) assignmentId: string,
    @Body(new ZodPipe(closeAssignmentSchema)) body: z.output<typeof closeAssignmentSchema>,
  ) {
    return this.reviewers.cancel(auth, assignmentId, body.reason);
  }

  @Post('assignments/:assignmentId/unresponsive')
  @HttpCode(204)
  unresponsive(
    @Auth() auth: AuthContext,
    @Param('assignmentId', uuid) assignmentId: string,
    @Body(new ZodPipe(closeAssignmentSchema)) body: z.output<typeof closeAssignmentSchema>,
  ) {
    return this.reviewers.markUnresponsive(auth, assignmentId, body.reason);
  }
}
