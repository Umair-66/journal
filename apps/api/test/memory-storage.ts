import type { ObjectStorage } from '../src/storage/storage.service';
import { SIGNED_URL_TTL_SECONDS } from '../src/storage/storage.service';

// In-process stand-in for S3/MinIO in integration tests (MinIO was not
// available on the build machine; see DECISIONS.md D-002).
export class MemoryStorage implements ObjectStorage {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();

  async put(bucket: string, key: string, body: Buffer, contentType: string): Promise<void> {
    this.objects.set(`${bucket}/${key}`, { body, contentType });
  }

  async get(bucket: string, key: string): Promise<Buffer> {
    const object = this.objects.get(`${bucket}/${key}`);
    if (!object) throw new Error(`No object ${bucket}/${key}`);
    return object.body;
  }

  async signedGetUrl(bucket: string, key: string): Promise<string> {
    return `memory://${bucket}/${key}?X-Amz-Expires=${SIGNED_URL_TTL_SECONDS}`;
  }

  // A direct upload's URL; the test puts the object itself (storage.put),
  // as the browser would.
  async signedPutUrl(bucket: string, key: string, contentType: string): Promise<string> {
    return `memory-put://${bucket}/${key}?content-type=${encodeURIComponent(contentType)}`;
  }

  async delete(bucket: string, key: string): Promise<void> {
    this.objects.delete(`${bucket}/${key}`);
  }

  // The key a signed URL points at, for reading back what a user would get.
  keyFromUrl(url: string): { bucket: string; key: string } {
    const match = /^memory:\/\/([^/]+)\/([^?]+)/.exec(url);
    if (!match) throw new Error(`Not a memory URL: ${url}`);
    return { bucket: match[1]!, key: match[2]! };
  }
}
