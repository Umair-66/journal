import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  PayloadTooLargeException,
  Post,
  mixin,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
  type Type,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import type { Observable } from 'rxjs';
import type { z } from 'zod';
import {
  directUploadReferenceSchema,
  directUploadRequestSchema,
  MAX_UPLOAD_BYTES,
  type ApiEnv,
  type DirectUploadResponse,
} from '@jbi/shared';
import type { AuthContext } from '../auth/auth-context';
import { Auth } from '../auth/decorators';
import { API_ENV } from '../config';
import { RateLimit } from '../common/rate-limit';
import { ZodPipe } from '../common/zod.pipe';
import type { UploadedFile } from '../submissions/files.service';
import { journalKey, OBJECT_STORAGE, SIGNED_URL_TTL_SECONDS, type ObjectStorage } from './storage.service';

// Direct uploads (UPLOADS_DIRECT, packages/shared/src/uploads.ts). A user's
// staged uploads live under journals/<journal>/uploads/<user>/<uuid> in the
// private bucket: nobody else can name them, and each is read once and
// deleted by the upload endpoint that takes it.

const STAGED = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function uploadPrefix(journalId: string, userId: string): string {
  return journalKey(journalId, `uploads/${userId}/`);
}

@Controller('uploads')
export class UploadsController {
  constructor(
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  // A presigned PUT into the private bucket, valid 15 minutes. 404 while
  // direct uploads are off, so the web app falls back to multipart.
  @Post()
  @HttpCode(201)
  @RateLimit('upload')
  async presign(@Auth() auth: AuthContext, @Body(new ZodPipe(directUploadRequestSchema)) body: z.output<typeof directUploadRequestSchema>): Promise<DirectUploadResponse> {
    if (!this.env.UPLOADS_DIRECT) throw new NotFoundException({ message: 'Direct uploads are off', code: 'direct_uploads_off' });
    const key = `${uploadPrefix(auth.journalId, auth.user.id)}${randomUUID()}`;
    const url = await this.storage.signedPutUrl(this.env.S3_BUCKET_PRIVATE, key, body.content_type);
    return { upload_key: key, url, method: 'PUT', headers: { 'content-type': body.content_type }, expires_in: SIGNED_URL_TTL_SECONDS };
  }
}

type UploadRequest = Request & { auth?: AuthContext; file?: UploadedFile };

// The file of an upload endpoint, either way it comes:
//   multipart/form-data   the file in `field`, as Multer reads it (as before)
//   application/json      { upload_key, filename, ... }: a direct upload,
//                         read from storage, checked to be the caller's,
//                         size-limited, then deleted from the staging area
// Either way the handler gets req.file = { originalname, buffer, size } and
// the other fields in req.body, and checks, scrubs and stores as before.
export function FileUpload(field = 'file', maxBytes = MAX_UPLOAD_BYTES): Type<NestInterceptor> {
  const Multipart = FileInterceptor(field, { limits: { fileSize: maxBytes, files: 1 } });

  @Injectable()
  class FileUploadInterceptor implements NestInterceptor {
    private readonly multipart: NestInterceptor = new Multipart();

    constructor(
      @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
      @Inject(API_ENV) private readonly env: ApiEnv,
    ) {}

    async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
      const req = ctx.switchToHttp().getRequest<UploadRequest>();
      if (!req.is('application/json')) return this.multipart.intercept(ctx, next) as Promise<Observable<unknown>>;
      const ref = directUploadReferenceSchema.safeParse(req.body);
      // No reference: no file (the handler answers "No file attached").
      if (!ref.success || !req.auth) return next.handle();
      const prefix = uploadPrefix(req.auth.journalId, req.auth.user.id);
      const key = ref.data.upload_key;
      if (!key.startsWith(prefix) || !STAGED.test(key.slice(prefix.length))) throw new ForbiddenException('That upload is not yours');
      let buffer: Buffer;
      try {
        buffer = await this.storage.get(this.env.S3_BUCKET_PRIVATE, key);
      } catch {
        throw new BadRequestException('The uploaded file was not found; upload it again');
      }
      // Read once: the staged copy goes whatever happens next.
      await this.storage.delete(this.env.S3_BUCKET_PRIVATE, key).catch(() => undefined);
      if (buffer.length > maxBytes) throw new PayloadTooLargeException(`A file may be at most ${Math.round(maxBytes / 1024 / 1024)} MB`);
      req.file = { originalname: ref.data.filename, buffer, size: buffer.length };
      const { upload_key: _key, filename: _name, ...rest } = req.body as Record<string, unknown>;
      req.body = rest;
      return next.handle();
    }
  }

  return mixin(FileUploadInterceptor);
}

@Module({ controllers: [UploadsController] })
export class UploadsModule {}
