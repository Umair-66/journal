import { createHash } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BYTES } from '@jbi/shared';
import { parseApiEnv } from '../src/config';
import { uploadPrefix } from '../src/storage/uploads';
import { allDocxText, makeDocx, PNG_BYTES } from './docx';
import { createTestApp, draftBody, loginAs, sectionId, type TestApp } from './helpers';

// The api as Vercel serverless functions (deploy/DEPLOY_FREE.md): the
// function entry, scheduled work through /internal/cron instead of Redis,
// and uploads straight to object storage instead of through the 4.5 MB
// request body.

const saved = { ...process.env };

describe('the serverless entry (src/serverless.ts)', () => {
  afterAll(() => {
    process.env = { ...saved };
  });

  it('boots the application once and serves requests through Express', async () => {
    process.env.QUEUE_DRIVER = 'none';
    process.env.DATABASE_POOL_MAX = '1';
    delete process.env.REDIS_URL;
    const { handler, serverlessApp } = await import('../src/serverless');
    const first = await request(handler).get('/health').expect(200);
    expect(first.body.status).toBe('ok');
    const journal = await request(handler).get('/public/journal').expect(200);
    expect(journal.body.slug).toBe('jbi');
    // The same application instance serves every later request.
    const app = await serverlessApp();
    await request(handler).get('/health/ready').expect(200);
    expect(await serverlessApp()).toBe(app);
    await app.close();
  });
});

describe('scheduled work without Redis: GET /internal/cron', () => {
  let t: TestApp;
  const SECRET = 'c'.repeat(48);

  beforeAll(async () => {
    Object.assign(process.env, { QUEUE_DRIVER: 'none', CRON_SECRET: SECRET });
    t = await createTestApp();
  });
  afterAll(async () => {
    process.env = { ...saved };
    await t.close();
  });

  it('refuses a call without the secret, or with the wrong one (401)', async () => {
    await t.http().get('/internal/cron').expect(401);
    await t.http().get('/internal/cron').set('Authorization', 'Bearer wrong').expect(401);
    await t.http().get('/internal/cron').set('Authorization', SECRET).expect(401); // not a bearer token
  });

  it('runs every job once with it, on whatever host the scheduler calls', async () => {
    const res = await t.http().get('/internal/cron').set('Host', 'jbi-api-abc123.vercel.app').set('Authorization', `Bearer ${SECRET}`).expect(200);
    expect(res.body.results.map((r: { job: string }) => r.job)).toEqual(['reminders', 'issue-countdown', 'deposits', 'compliance', 'billing', 'domains']);
    expect(res.body.results.every((r: { ok: boolean }) => r.ok)).toBe(true);
  });

  it('answers 404 while CRON_SECRET is unset', async () => {
    delete process.env.CRON_SECRET;
    const other = await createTestApp();
    await other.http().get('/internal/cron').set('Authorization', `Bearer ${SECRET}`).expect(404);
    await other.close();
  });
});

describe('direct uploads (UPLOADS_DIRECT)', () => {
  let t: TestApp;

  beforeAll(async () => {
    process.env.UPLOADS_DIRECT = 'true';
    t = await createTestApp();
  });
  afterAll(async () => {
    process.env = { ...saved };
    await t.close();
  });

  async function newDraft() {
    const { user, agent } = await loginAs(t);
    const created = await agent.post('/submissions').send(await draftBody(t.db, await sectionId(t.db), 'research_article')).expect(201);
    return { user, agent, id: created.body.id as string };
  }

  // What the browser does with the presigned URL.
  async function presignAndPut(agent: Awaited<ReturnType<typeof newDraft>>['agent'], body: Buffer, filename: string, contentType: string) {
    const grant = (await agent.post('/uploads').send({ filename, content_type: contentType, size: body.length }).expect(201)).body;
    await t.storage.put(process.env.S3_BUCKET_PRIVATE!, grant.upload_key, body, contentType);
    return grant as { upload_key: string; url: string; headers: Record<string, string>; expires_in: number };
  }

  it('grants a PUT URL under the caller’s own staging prefix', async () => {
    const { user, agent } = await newDraft();
    const grant = (await agent.post('/uploads').send({ filename: 'paper.docx', content_type: 'application/octet-stream', size: 1234 }).expect(201)).body;
    expect(grant.upload_key).toMatch(new RegExp(`^${uploadPrefix(t.jbi, user.id)}[0-9a-f-]{36}$`));
    expect(grant).toMatchObject({ method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, expires_in: 900 });
    expect(grant.url).toMatch(/^memory-put:\/\/jbi-private\//);
    await agent.post('/uploads').send({ filename: 'big.pdf', content_type: 'application/pdf', size: MAX_UPLOAD_BYTES + 1 }).expect(400);
    await t.http().post('/uploads').send({ filename: 'a', content_type: 'a', size: 1 }).expect(401);
  });

  it('takes the uploaded manuscript by reference: scrubbed, hashed and stored as a multipart upload is; staging emptied', async () => {
    const { agent, id } = await newDraft();
    const docx = await makeDocx({ author: 'Dr Farah Siddiqui', company: 'Siddiqui Lab' });
    const grant = await presignAndPut(agent, docx, 'paper.docx', 'application/octet-stream');

    const res = await agent.post(`/submissions/${id}/files`).send({ kind: 'manuscript_anonymised', upload_key: grant.upload_key, filename: 'paper.docx' }).expect(201);
    expect(res.body.scrubbed).toBe(true);
    const row = await t.db.one<{ storage_key: string; sha256: string; original_name: string; scrub_report: { removed_parts: string[] } }>(
      'SELECT storage_key, sha256, original_name, scrub_report FROM submission_files WHERE public_id = $1',
      [res.body.id],
    );
    const stored = await t.storage.get(process.env.S3_BUCKET_PRIVATE!, row!.storage_key);
    expect(await allDocxText(stored)).not.toContain('Farah Siddiqui');
    expect(row!.sha256).toBe(createHash('sha256').update(stored).digest('hex'));
    expect(row!.original_name).toBe('paper.docx');
    expect(row!.scrub_report.removed_parts).toContain('docProps/core.xml');
    expect(row!.storage_key).toMatch(new RegExp(`^journals/${t.jbi}/submissions/${id}/`));
    // The staged copy is gone, and the reference cannot be used again.
    expect(t.storage.objects.has(`${process.env.S3_BUCKET_PRIVATE}/${grant.upload_key}`)).toBe(false);
    await agent.post(`/submissions/${id}/files`).send({ kind: 'figure', upload_key: grant.upload_key, filename: 'again.png' }).expect(400);
  });

  it('refuses another user’s upload, and a key outside the staging area (403)', async () => {
    const { agent: mine } = await newDraft();
    const { agent: theirs, id } = await newDraft();
    const grant = await presignAndPut(mine, PNG_BYTES, 'figure.png', 'image/png');
    await theirs.post(`/submissions/${id}/files`).send({ kind: 'figure', upload_key: grant.upload_key, filename: 'figure.png' }).expect(403);
    await theirs.post(`/submissions/${id}/files`).send({ kind: 'figure', upload_key: `journals/${t.jbi}/submissions/x/y.png`, filename: 'y.png' }).expect(403);
    // Still there for its owner.
    expect(t.storage.objects.has(`${process.env.S3_BUCKET_PRIVATE}/${grant.upload_key}`)).toBe(true);
  });

  it('refuses a staged file over the endpoint’s limit, whatever size the request claimed', async () => {
    const { agent, id } = await newDraft();
    const grant = (await agent.post('/uploads').send({ filename: 'huge.pdf', content_type: 'application/pdf', size: 10 }).expect(201)).body;
    await t.storage.put(process.env.S3_BUCKET_PRIVATE!, grant.upload_key, Buffer.alloc(MAX_UPLOAD_BYTES + 1), 'application/pdf');
    await agent.post(`/submissions/${id}/files`).send({ kind: 'supplementary', upload_key: grant.upload_key, filename: 'huge.pdf' }).expect(413);
    expect(t.storage.objects.has(`${process.env.S3_BUCKET_PRIVATE}/${grant.upload_key}`)).toBe(false);
  });

  it('still takes multipart uploads', async () => {
    const { agent, id } = await newDraft();
    await agent.post(`/submissions/${id}/files`).field('kind', 'figure').attach('file', PNG_BYTES, 'figure.png').expect(201);
  });

  it('is off unless UPLOADS_DIRECT is set: POST /uploads answers 404 and the web app posts multipart', async () => {
    delete process.env.UPLOADS_DIRECT;
    const off = await createTestApp();
    const { agent } = await loginAs(off);
    const res = await agent.post('/uploads').send({ filename: 'a.pdf', content_type: 'application/pdf', size: 10 }).expect(404);
    expect(res.body.code).toBe('direct_uploads_off');
    await off.close();
  });
});

describe('the serverless environment', () => {
  const base = { ...process.env };

  it('needs no Redis when the queue is none; needs it for BullMQ', () => {
    const { REDIS_URL: _r, ...noRedis } = base;
    expect(parseApiEnv({ ...noRedis, QUEUE_DRIVER: 'none' }).REDIS_URL).toBeUndefined();
    expect(() => parseApiEnv({ ...noRedis, QUEUE_DRIVER: 'bullmq' })).toThrow(/REDIS_URL/);
  });

  it('sizes the database pool from DATABASE_POOL_MAX (default 10)', () => {
    const { DATABASE_POOL_MAX: _p, ...rest } = base;
    expect(parseApiEnv(rest).DATABASE_POOL_MAX).toBe(10);
    expect(parseApiEnv({ ...rest, DATABASE_POOL_MAX: '1' }).DATABASE_POOL_MAX).toBe(1);
  });

  it('wants a long CRON_SECRET', () => {
    expect(() => parseApiEnv({ ...base, CRON_SECRET: 'short' })).toThrow(/CRON_SECRET/);
  });
});
