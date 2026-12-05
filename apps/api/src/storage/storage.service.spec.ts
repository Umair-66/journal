import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ApiEnv } from '@jbi/shared';
import { publicFileUrl, S3Storage } from './storage.service';

// The S3 abstraction against an endpoint shaped like Supabase Storage's
// (a path prefix, path-style buckets, a project region), served by a local
// stand-in that records what the client sends. test/infra.spec.ts runs the
// same client against a real MinIO.

describe('publicFileUrl', () => {
  it('joins the public bucket base and the key, whatever the provider', () => {
    expect(publicFileUrl('https://files.jbi-platform.example/jbi-public', 'journals/j1/galleys/a.pdf')).toBe(
      'https://files.jbi-platform.example/jbi-public/journals/j1/galleys/a.pdf',
    );
    expect(publicFileUrl('https://abcd.supabase.co/storage/v1/object/public/jbi-public/', '/journals/j1/board/x y.png')).toBe(
      'https://abcd.supabase.co/storage/v1/object/public/jbi-public/journals/j1/board/x%20y.png',
    );
  });
});

describe('S3Storage on an S3-compatible endpoint with a path prefix (Supabase Storage)', () => {
  const seen: { method: string; url: string; headers: IncomingHttpHeaders; body: string }[] = [];
  const objects = new Map<string, string>();
  let server: Server;
  let endpoint: string;
  let storage: S3Storage;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        seen.push({ method: req.method!, url: req.url!, headers: req.headers, body });
        const path = new URL(req.url!, 'http://x').pathname;
        if (req.method === 'PUT') {
          objects.set(path, body);
          res.writeHead(200, { etag: '"e"' }).end();
        } else if (req.method === 'GET' && objects.has(path)) {
          res.writeHead(200, { 'content-type': 'text/plain', 'content-length': Buffer.byteLength(objects.get(path)!) }).end(objects.get(path));
        } else res.writeHead(404).end();
      });
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/storage/v1/s3`;
    storage = new S3Storage({
      S3_ENDPOINT: endpoint,
      S3_REGION: 'ap-southeast-1',
      S3_FORCE_PATH_STYLE: true,
      S3_ACCESS_KEY_ID: 'supabase-access-key',
      S3_SECRET_ACCESS_KEY: 'supabase-secret-key',
    } as ApiEnv);
  });
  afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

  it('writes and reads path-style under the endpoint’s path, without the checksums other stores reject', async () => {
    await storage.put('jbi-private', 'journals/j1/submissions/m.docx', Buffer.from('manuscript'), 'application/octet-stream');
    const put = seen.find((r) => r.method === 'PUT')!;
    expect(new URL(put.url, 'http://x').pathname).toBe('/storage/v1/s3/jbi-private/journals/j1/submissions/m.docx');
    expect(put.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=supabase-access-key\/\d{8}\/ap-southeast-1\/s3\/aws4_request/);
    expect(Object.keys(put.headers).filter((h) => h.startsWith('x-amz-checksum') || h === 'x-amz-sdk-checksum-algorithm' || h === 'x-amz-trailer')).toEqual([]);
    expect(put.body).toBe('manuscript');
    expect((await storage.get('jbi-private', 'journals/j1/submissions/m.docx')).toString()).toBe('manuscript');
  });

  it('signs download links as SigV4 query strings against the same endpoint, with the download name', async () => {
    const url = new URL(await storage.signedGetUrl('jbi-private', 'journals/j1/submissions/m.docx', 'paper "final".docx'));
    expect(`${url.origin}${url.pathname}`).toBe(`${endpoint}/jbi-private/journals/j1/submissions/m.docx`);
    expect(url.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256');
    expect(url.searchParams.get('X-Amz-Credential')).toMatch(/^supabase-access-key\/\d{8}\/ap-southeast-1\/s3\/aws4_request$/);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    expect(url.searchParams.get('response-content-disposition')).toBe('attachment; filename="paper _final_.docx"');
    // The link is fetched as is.
    const res = await fetch(url);
    expect(await res.text()).toBe('manuscript');
  });

  // Supabase's other S3 sign-in: project ref, anon key, and a JWT as the
  // session token. It goes with every request and in every signed link.
  it('sends S3_SESSION_TOKEN with each request and in signed links', async () => {
    const withToken = new S3Storage({
      S3_ENDPOINT: endpoint,
      S3_REGION: 'ap-southeast-1',
      S3_FORCE_PATH_STYLE: true,
      S3_ACCESS_KEY_ID: 'projectref',
      S3_SECRET_ACCESS_KEY: 'anon-key',
      S3_SESSION_TOKEN: 'service-role-jwt',
    } as ApiEnv);
    seen.length = 0;
    await withToken.put('jbi-public', 'k.txt', Buffer.from('x'), 'text/plain');
    expect(seen[0]!.headers['x-amz-security-token']).toBe('service-role-jwt');
    expect(seen[0]!.headers.authorization).toMatch(/Credential=projectref\//);
    const url = new URL(await withToken.signedGetUrl('jbi-private', 'k.txt', 'k.txt'));
    expect(url.searchParams.get('X-Amz-Security-Token')).toBe('service-role-jwt');
  });
});
