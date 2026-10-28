import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { EDITORIAL_ROLES, MAX_UPLOAD_BYTES, productionResponseSchema, productionUploadNoteSchema } from '@agriome/shared';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import type { UploadedFile as Upload } from '../submissions/files.service';
import { ProductionService } from './production.service';
import { RateLimit } from '../common/rate-limit';

const uuid = new ParseUUIDPipe({ version: '4' });
const upload = FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

// Production staff routes. Which of these roles may do what is decided per
// action by ProductionService.asProduction (403 otherwise).
@Controller('production')
@Roles(...EDITORIAL_ROLES, 'copyeditor', 'layout_editor', 'proofreader')
export class ProductionController {
  constructor(private readonly production: ProductionService) {}

  @Get()
  worklist(@Auth() auth: AuthContext) {
    return this.production.worklist(auth);
  }

  @Get('submissions/:id')
  view(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.production.view(auth, id);
  }

  @Get('submissions/:id/files/:fileId/url')
  fileUrl(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Param('fileId', uuid) fileId: string) {
    return this.production.fileUrl(auth, id, fileId);
  }

  @Post('submissions/:id/start')
  @HttpCode(204)
  start(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.production.start(auth, id);
  }

  @Post('submissions/:id/copyedits')
  @HttpCode(204)
  @UseInterceptors(upload)
  @RateLimit('upload')
  copyedit(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(productionUploadNoteSchema)) body: z.output<typeof productionUploadNoteSchema>,
    @UploadedFile() file: Upload | undefined,
  ) {
    return this.production.upload(auth, id, 'copyediting', file, body.note);
  }

  @Post('submissions/:id/start-proofreading')
  @HttpCode(204)
  startProofreading(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.production.startProofreading(auth, id);
  }

  @Post('submissions/:id/proofs')
  @HttpCode(204)
  @UseInterceptors(upload)
  @RateLimit('upload')
  proof(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(productionUploadNoteSchema)) body: z.output<typeof productionUploadNoteSchema>,
    @UploadedFile() file: Upload | undefined,
  ) {
    return this.production.upload(auth, id, 'proofreading', file, body.note);
  }

  @Post('submissions/:id/rounds/:roundId/sign-off')
  @HttpCode(204)
  signOff(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Param('roundId', uuid) roundId: string) {
    return this.production.signOff(auth, id, roundId);
  }

  @Post('submissions/:id/galley')
  @HttpCode(204)
  galley(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.production.publishGalley(auth, id);
  }

  @Post('articles/:id/publish')
  @HttpCode(204)
  publish(@Auth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.production.publishOnlineFirst(auth, id);
  }
}

// The author's side of production: approve or comment on a copyedit or proof.
// Author guard: only the submitter (403 otherwise).
@Controller('submissions')
export class ProductionAuthorController {
  constructor(private readonly production: ProductionService) {}

  @Post(':id/production/:roundId/respond')
  @HttpCode(204)
  respond(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Param('roundId', uuid) roundId: string,
    @Body(new ZodPipe(productionResponseSchema)) body: z.output<typeof productionResponseSchema>,
  ) {
    return this.production.authorRespond(auth, id, roundId, body);
  }
}
