import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_UPLOAD_BYTES, respondToInvitationSchema, reviewReportSchema } from '@jbi/shared';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { RateLimit } from '../common/rate-limit';
import { Database } from '../db/database';
import type { UploadedFile as Upload } from '../submissions/files.service';
import { ReviewerService } from './reviewer.service';

const uuid = new ParseUUIDPipe({ version: '4' });

// Reviewer routes. The reviewer guard (ReviewerService.own) refuses any
// assignment not made to the caller (403).
@Controller('reviewer/assignments')
@Roles('reviewer')
export class ReviewerController {
  constructor(
    private readonly reviewer: ReviewerService,
    private readonly db: Database,
  ) {}

  // Labels and guidance for the review form (editable in the admin portal).
  @Get('form')
  async form(@Auth() auth: AuthContext) {
    const { rows } = await this.db.query(
      'SELECT field, label, help_text FROM review_form_settings WHERE journal_id = $1 ORDER BY sort_order',
      [auth.journalId],
    );
    return rows;
  }

  @Get()
  list(@Auth() auth: AuthContext) {
    return this.reviewer.list(auth);
  }

  @Get(':id')
  view(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.reviewer.view(auth, id);
  }

  @Post(':id/respond')
  @HttpCode(204)
  respond(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(respondToInvitationSchema)) body: z.output<typeof respondToInvitationSchema>,
  ) {
    return this.reviewer.respond(auth, id, body);
  }

  @Post(':id/report')
  @HttpCode(204)
  submitReport(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(reviewReportSchema)) body: z.output<typeof reviewReportSchema>,
  ) {
    return this.reviewer.submitReport(auth, id, body);
  }

  @Post(':id/attachment')
  @HttpCode(204)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  @RateLimit('upload')
  uploadAttachment(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @UploadedFile() file: Upload | undefined) {
    return this.reviewer.uploadAttachment(auth, id, file);
  }

  @Delete(':id/attachment')
  @HttpCode(204)
  removeAttachment(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.reviewer.removeAttachment(auth, id);
  }

  @Get(':id/files/:fileId/url')
  fileUrl(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Param('fileId', uuid) fileId: string) {
    return this.reviewer.fileUrl(auth, id, fileId);
  }
}
