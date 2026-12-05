import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Global, Module } from '@nestjs/common';
import type { ApiEnv } from '@jbi/shared';
import { API_ENV } from '../config';

export const OBJECT_STORAGE = Symbol('OBJECT_STORAGE');

// Every object a journal stores lives under its own prefix (Phase 9):
// journals/<journal_id>/submissions/…, journals/<journal_id>/galleys/…
export function journalKey(journalId: string, path: string): string {
  return `journals/${journalId}/${path.replace(/^\/+/, '')}`;
}

// Signed download URLs for private files live for 15 minutes.
export const SIGNED_URL_TTL_SECONDS = 15 * 60;

export interface ObjectStorage {
  put(bucket: string, key: string, body: Buffer, contentType: string): Promise<void>;
  get(bucket: string, key: string): Promise<Buffer>;
  // A time-limited GET URL. The file is never streamed through the api.
  signedGetUrl(bucket: string, key: string, downloadName: string): Promise<string>;
  // A time-limited PUT URL for a direct upload from the browser; the PUT must
  // send exactly this Content-Type (it is signed).
  signedPutUrl(bucket: string, key: string, contentType: string): Promise<string>;
  delete(bucket: string, key: string): Promise<void>;
}

// The public address of an object in the public bucket: PUBLIC_FILES_URL is
// the bucket's base as readers reach it, which differs by provider:
//   MinIO behind Caddy   https://files.<domain>/jbi-public
//   Supabase Storage     https://<ref>.supabase.co/storage/v1/object/public/jbi-public
// Each key segment is escaped; the key's slashes stay.
export function publicFileUrl(base: string, key: string): string {
  const path = key.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
  return `${base.replace(/\/+$/, '')}/${path}`;
}

export class S3Storage implements ObjectStorage {
  private readonly client: S3Client;

  // Any S3-compatible store: AWS, MinIO (self-hosted), Supabase Storage's S3
  // endpoint (https://<ref>.storage.supabase.co/storage/v1/s3, region the
  // project's, path-style addressing). Signed links are SigV4 query-string
  // URLs against that same endpoint.
  constructor(env: ApiEnv) {
    this.client = new S3Client({
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
        ...(env.S3_SESSION_TOKEN ? { sessionToken: env.S3_SESSION_TOKEN } : {}),
      },
      // The SDK otherwise adds CRC32 checksums (and streaming trailers) to
      // every upload, which S3-compatible stores other than AWS reject or
      // mishandle. Only when an operation requires one.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async put(bucket: string, key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  async get(bucket: string, key: string): Promise<Buffer> {
    const out = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    return Buffer.from(await out.Body!.transformToByteArray());
  }

  signedPutUrl(bucket: string, key: string, contentType: string): Promise<string> {
    return getSignedUrl(this.client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType }), {
      expiresIn: SIGNED_URL_TTL_SECONDS,
    });
  }

  async delete(bucket: string, key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }

  signedGetUrl(bucket: string, key: string, downloadName: string): Promise<string> {
    const safeName = downloadName.replace(/["\\\r\n]/g, '_');
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentDisposition: `attachment; filename="${safeName}"`,
      }),
      { expiresIn: SIGNED_URL_TTL_SECONDS },
    );
  }
}

@Global()
@Module({
  providers: [
    { provide: OBJECT_STORAGE, inject: [API_ENV], useFactory: (env: ApiEnv) => new S3Storage(env) },
  ],
  exports: [OBJECT_STORAGE],
})
export class StorageModule {}
