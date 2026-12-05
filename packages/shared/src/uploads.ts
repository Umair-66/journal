import { z } from 'zod';
import { MAX_UPLOAD_BYTES } from './submission';

// Direct uploads (UPLOADS_DIRECT): the browser asks the api for a presigned
// PUT URL into the private bucket (POST /uploads), puts the file there
// itself, then calls the usual upload endpoint with JSON naming the object
// ({ upload_key, filename, ...the endpoint's other fields }). Files never
// pass through the api's request body, which serverless hosts cap (Vercel:
// 4.5 MB). The api then reads, checks, scrubs and stores the file exactly as
// it does a multipart upload.

export const directUploadRequestSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  content_type: z.string().trim().min(1).max(255),
  size: z.number().int().positive().max(MAX_UPLOAD_BYTES, `A file may be at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`),
});

export interface DirectUploadResponse {
  upload_key: string;
  url: string;
  method: 'PUT';
  // Send exactly these headers with the PUT (they are signed).
  headers: Record<string, string>;
  expires_in: number;
}

// What an upload endpoint takes in place of the multipart file.
export const directUploadReferenceSchema = z.object({
  upload_key: z.string().min(1).max(512),
  filename: z.string().trim().min(1).max(255),
});
