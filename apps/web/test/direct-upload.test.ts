import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../lib/client-api';

// Uploads through api(): straight to object storage when the api offers it
// (UPLOADS_DIRECT), multipart otherwise.

afterEach(() => vi.unstubAllGlobals());

function form() {
  const f = new FormData();
  f.set('kind', 'manuscript_anonymised');
  f.set('file', new File([new Uint8Array([0x50, 0x4b, 3, 4])], 'paper.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
  return f;
}

describe('api() with a file', () => {
  it('presigns, PUTs the file to storage, then posts JSON naming it', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      if (url === '/api/uploads') {
        return json(201, {
          upload_key: 'journals/j/uploads/u/0f8fad5b-d9cb-469f-a165-70867728950e',
          url: 'https://ref.storage.supabase.co/storage/v1/s3/jbi-private/journals/j/uploads/u/0f8fad5b?X-Amz-Signature=abc',
          method: 'PUT',
          headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
          expires_in: 900,
        });
      }
      if (url.startsWith('https://ref.storage.supabase.co/')) return new Response(null, { status: 200 });
      return json(201, { id: 'f1', scrubbed: true });
    });

    const out = await api<{ id: string }>('/submissions/s1/files', { form: form() });
    expect(out.id).toBe('f1');
    expect(calls.map((c) => c.url)).toEqual([
      '/api/uploads',
      'https://ref.storage.supabase.co/storage/v1/s3/jbi-private/journals/j/uploads/u/0f8fad5b?X-Amz-Signature=abc',
      '/api/submissions/s1/files',
    ]);
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      filename: 'paper.docx',
      content_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      size: 4,
    });
    expect(calls[1]!.init.method).toBe('PUT');
    expect(calls[1]!.init.body).toBeInstanceOf(File);
    // No cookie, no CSRF header to storage: only the signed URL.
    expect(calls[1]!.init.credentials).toBeUndefined();
    expect(JSON.parse(calls[2]!.init.body as string)).toEqual({
      kind: 'manuscript_anonymised',
      upload_key: 'journals/j/uploads/u/0f8fad5b-d9cb-469f-a165-70867728950e',
      filename: 'paper.docx',
    });
    expect((calls[2]!.init.headers as Record<string, string>)['content-type']).toBe('application/json');
  });

  it('posts multipart, as before, when the api has direct uploads off (404)', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url === '/api/uploads') return new Response(JSON.stringify({ code: 'direct_uploads_off' }), { status: 404, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify({ id: 'f2' }), { status: 201, headers: { 'content-type': 'application/json' } });
    });
    await api('/submissions/s1/files', { form: form() });
    expect(calls.map((c) => c.url)).toEqual(['/api/uploads', '/api/submissions/s1/files']);
    expect(calls[1]!.init.body).toBeInstanceOf(FormData);
  });

  it('reports storage refusing the PUT, and does not post the form', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      if (url === '/api/uploads') return new Response(JSON.stringify({ upload_key: 'k', url: 'https://store/x', headers: {} }), { status: 201, headers: { 'content-type': 'application/json' } });
      return new Response(null, { status: 403 });
    });
    await expect(api('/submissions/s1/files', { form: form() })).rejects.toThrow(/storage answered 403/);
    expect(urls).toEqual(['/api/uploads', 'https://store/x']);
  });
});
