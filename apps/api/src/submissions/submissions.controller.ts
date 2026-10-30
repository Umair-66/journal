import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  declarationsSchema,
  fileKindSchema,
  MAX_UPLOAD_BYTES,
  metadataSchema,
  submissionTypeSchema,
  submitSchema,
  withdrawSchema,
} from '@agriome/shared';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth-context';
import { Auth, RequireVerifiedEmail, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { AccessService } from './access.service';
import { FilesService, type UploadedFile as Upload } from './files.service';
import { SubmissionsService } from './submissions.service';
import { RateLimit } from '../common/rate-limit';

const uuid = new ParseUUIDPipe({ version: '4' });

// Author routes. Every route below the list is guarded by AccessService:
// only the submitting author reaches a submission here (403 otherwise).
@Controller('submissions')
export class SubmissionsController {
  constructor(
    private readonly submissions: SubmissionsService,
    private readonly files: FilesService,
    private readonly access: AccessService,
  ) {}

  @Get()
  list(@Auth() auth: AuthContext) {
    return this.submissions.listMine(auth);
  }

  @Post()
  @Roles('author')
  @RequireVerifiedEmail()
  create(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(submissionTypeSchema)) body: z.output<typeof submissionTypeSchema>,
  ) {
    return this.submissions.create(auth, body);
  }

  @Get(':id')
  view(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.submissions.authorView(auth, id);
  }

  @Patch(':id/type')
  @HttpCode(204)
  updateType(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(submissionTypeSchema)) body: z.output<typeof submissionTypeSchema>,
  ) {
    return this.submissions.updateType(auth, id, body);
  }

  @Put(':id/metadata')
  @HttpCode(204)
  updateMetadata(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(metadataSchema)) body: z.output<typeof metadataSchema>,
  ) {
    return this.submissions.updateMetadata(auth, id, body);
  }

  @Post(':id/files')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } }))
  @RateLimit('upload')
  async upload(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body('kind', new ZodPipe(fileKindSchema)) kind: z.output<typeof fileKindSchema>,
    @UploadedFile() file: Upload | undefined,
  ) {
    const submission = await this.access.asSubmitter(auth, id);
    return this.files.uploadByAuthor(auth, submission, kind, file);
  }

  @Delete(':id/files/:fileId')
  @HttpCode(204)
  async removeFile(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Param('fileId', uuid) fileId: string,
  ) {
    const submission = await this.access.asSubmitter(auth, id);
    await this.files.deleteByAuthor(auth, submission, fileId);
  }

  @Get(':id/files/:fileId/url')
  async fileUrl(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Param('fileId', uuid) fileId: string,
  ) {
    return this.submissions.authorFileUrl(auth, id, fileId);
  }

  @Put(':id/declarations')
  @HttpCode(204)
  updateDeclarations(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(declarationsSchema)) body: z.output<typeof declarationsSchema>,
  ) {
    return this.submissions.updateDeclarations(auth, id, body);
  }

  @Post(':id/withdraw')
  @HttpCode(204)
  withdraw(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(withdrawSchema)) body: z.output<typeof withdrawSchema>,
  ) {
    return this.submissions.withdraw(auth, id, body);
  }

  @Post(':id/submit')
  @HttpCode(200)
  submit(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(submitSchema)) body: z.output<typeof submitSchema>,
  ) {
    return this.submissions.submit(auth, id, body);
  }
}
