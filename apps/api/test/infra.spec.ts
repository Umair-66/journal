import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import IORedis from 'ioredis';
import nodemailer from 'nodemailer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseApiEnv } from '../src/config';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { publicFileUrl, S3Storage, SIGNED_URL_TTL_SECONDS } from '../src/storage/storage.service';

// Opt-in: runs against the real docker-compose services (MinIO, Mailpit,
// Redis). `INFRA_TESTS=1 pnpm --filter @jbi/api test test/infra.spec.ts`.
// Skipped in the normal suite and in CI, which have no MinIO or Mailpit.
const enabled = process.env.INFRA_TESTS === '1';
const MAILPIT_API = process.env.MAILPIT_API ?? 'http://localhost:8025/api/v1';

describe.skipIf(!enabled)('real infrastructure', () => {
  // setup-env.ts overrides these for the doubles; restore the .env values.
  const env = parseApiEnv({
    ...process.env,
    S3_ACCESS_KEY_ID: process.env.INFRA_S3_ACCESS_KEY_ID ?? 'jbi',
    S3_SECRET_ACCESS_KEY: process.env.INFRA_S3_SECRET_ACCESS_KEY ?? 'jbi-dev-secret',
  });

  describe('MinIO', () => {
    const storage = new S3Storage(env);

    // The free deployment names its storage the way Supabase does
    // (S3_ACCESS_KEY, S3_SECRET_KEY, S3_PRIVATE_BUCKET, S3_PUBLIC_BUCKET) and
    // reaches it path-style; the same client works against MinIO so.
    it('works configured by the providers’ names, path-style, and publishes to an anonymous public URL', async () => {
      const {
        S3_ACCESS_KEY_ID: _a,
        S3_SECRET_ACCESS_KEY: _b,
        S3_BUCKET_PRIVATE: _c,
        S3_BUCKET_PUBLIC: _d,
        ...rest
      } = process.env;
      const aliased = parseApiEnv({
        ...rest,
        S3_ACCESS_KEY: process.env.INFRA_S3_ACCESS_KEY_ID ?? 'jbi',
        S3_SECRET_KEY: process.env.INFRA_S3_SECRET_ACCESS_KEY ?? 'jbi-dev-secret',
        S3_PRIVATE_BUCKET: env.S3_BUCKET_PRIVATE,
        S3_PUBLIC_BUCKET: env.S3_BUCKET_PUBLIC,
        S3_FORCE_PATH_STYLE: 'true',
        PUBLIC_FILES_URL: `${env.S3_ENDPOINT}/${env.S3_BUCKET_PUBLIC}/`,
      });
      const s3 = new S3Storage(aliased);
      const key = `infra-test/${randomUUID()}/galley.pdf`;
      await s3.put(aliased.S3_BUCKET_PUBLIC, key, Buffer.from('%PDF-1.7 galley'), 'application/pdf');
      const url = publicFileUrl(aliased.PUBLIC_FILES_URL, key);
      expect(url).toBe(`${env.S3_ENDPOINT}/${env.S3_BUCKET_PUBLIC}/${key}`);
      const res = await fetch(url);
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('%PDF-1.7 galley');
      // The private bucket, through the same aliased client: signed only.
      await s3.put(aliased.S3_BUCKET_PRIVATE, key, Buffer.from('private'), 'text/plain');
      expect((await fetch(await s3.signedGetUrl(aliased.S3_BUCKET_PRIVATE, key, 'x.txt'))).status).toBe(200);
      expect((await fetch(publicFileUrl(`${env.S3_ENDPOINT}/${aliased.S3_BUCKET_PRIVATE}`, key))).status).toBe(403);
    });

    it('stores a private object and serves it only through a signed URL', async () => {
      const key = `infra-test/${randomUUID()}.txt`;
      await storage.put(env.S3_BUCKET_PRIVATE, key, Buffer.from('private manuscript'), 'text/plain');
      expect((await storage.get(env.S3_BUCKET_PRIVATE, key)).toString()).toBe('private manuscript');

      const signed = await storage.signedGetUrl(env.S3_BUCKET_PRIVATE, key, 'paper.txt');
      const ok = await fetch(signed);
      expect(ok.status).toBe(200);
      expect(await ok.text()).toBe('private manuscript');
      expect(ok.headers.get('content-disposition')).toBe('attachment; filename="paper.txt"');

      const anonymous = await fetch(`${env.S3_ENDPOINT}/${env.S3_BUCKET_PRIVATE}/${key}`);
      expect(anonymous.status).toBe(403);
    });

    // DELIVERY_PLAN 5: a signed URL for a private file expires and cannot be
    // reused. A URL signed one TTL and a second ago is past its lifetime now.
    it('refuses a signed URL once it has expired, and a signature reused for another object', async () => {
      const key = `infra-test/${randomUUID()}.txt`;
      const other = `infra-test/${randomUUID()}.txt`;
      await storage.put(env.S3_BUCKET_PRIVATE, key, Buffer.from('private manuscript'), 'text/plain');
      await storage.put(env.S3_BUCKET_PRIVATE, other, Buffer.from('another manuscript'), 'text/plain');
      const client = new S3Client({
        endpoint: env.S3_ENDPOINT,
        region: env.S3_REGION,
        forcePathStyle: env.S3_FORCE_PATH_STYLE,
        credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
      });
      const expired = await getSignedUrl(client, new GetObjectCommand({ Bucket: env.S3_BUCKET_PRIVATE, Key: key }), {
        expiresIn: SIGNED_URL_TTL_SECONDS,
        signingDate: new Date(Date.now() - (SIGNED_URL_TTL_SECONDS + 1) * 1000),
      });
      const refused = await fetch(expired);
      expect(refused.status).toBe(403);
      expect(await refused.text()).toMatch(/expired/i);

      const valid = await storage.signedGetUrl(env.S3_BUCKET_PRIVATE, key, 'paper.txt');
      expect((await fetch(valid)).status).toBe(200);
      const reused = await fetch(valid.replace(key, other));
      expect(reused.status).toBe(403);
    });

    it('serves the public bucket anonymously (galleys)', async () => {
      const key = `infra-test/${randomUUID()}.pdf`;
      await storage.put(env.S3_BUCKET_PUBLIC, key, Buffer.from('%PDF-1.4'), 'application/pdf');
      const res = await fetch(`${env.S3_ENDPOINT}/${env.S3_BUCKET_PUBLIC}/${key}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
    });

    it('answers citation_pdf_url as Google Scholar fetches it: 200, application/pdf, no redirect, no auth', async () => {
      const key = `galleys/${randomUUID()}.pdf`;
      await storage.put(env.S3_BUCKET_PUBLIC, key, Buffer.from('%PDF-1.4'), 'application/pdf');
      // The URL the article page puts in citation_pdf_url (PublicService, PublicationService.galleyUrl).
      const url = `${env.PUBLIC_FILES_URL}/${key}`;
      expect(url).toMatch(/^https?:\/\//);
      const res = await fetch(url, { redirect: 'manual' });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
    });
  });

  describe('Mailpit', () => {
    it('delivers over SMTP from noreply@jbi.example with no Reply-To', async () => {
      const subject = `infra-test ${randomUUID()}`;
      const transport = nodemailer.createTransport({ host: env.SMTP_HOST, port: env.SMTP_PORT, secure: false });
      await transport.sendMail({
        from: { name: 'Journal of Bioscience Integration', address: env.MAIL_FROM },
        to: 'someone@example.org',
        subject,
        text: 'hello',
      });
      const search = (await (await fetch(`${MAILPIT_API}/search?query=${encodeURIComponent(`subject:"${subject}"`)}`)).json()) as {
        messages: { ID: string }[];
      };
      expect(search.messages).toHaveLength(1);
      const headers = (await (await fetch(`${MAILPIT_API}/message/${search.messages[0]!.ID}/headers`)).json()) as Record<
        string,
        string[]
      >;
      expect(headers.From).toEqual(['Journal of Bioscience Integration <noreply@jbi.example>']);
      expect(headers['Reply-To']).toBeUndefined();
    });
  });

  describe('Redis / BullMQ', () => {
    let redis: IORedis;
    beforeAll(() => {
      redis = new IORedis(env.REDIS_URL!, { maxRetriesPerRequest: null });
    });
    afterAll(() => redis.disconnect());

    it('registers all six jobs (reminders, issue countdown, deposits, compliance, billing, domains) as BullMQ job schedulers', async () => {
      const { ReminderScheduler, ScheduledJobs, RemindersService } = await import('../src/jobs/jobs.module').then(async (m) => ({
        ReminderScheduler: m.ReminderScheduler,
        ScheduledJobs: m.ScheduledJobs,
        RemindersService: (await import('../src/jobs/reminders.service')).RemindersService,
      }));
      const { API_ENV } = await import('../src/config');
      const { IssueCountdownService } = await import('../src/jobs/issue-countdown.service');
      const { DepositsService } = await import('../src/deposits/deposits.service');
      const { ComplianceService } = await import('../src/compliance/compliance.service');
      const { BillingService } = await import('../src/platform/billing.service');
      const { PlatformService } = await import('../src/platform/platform.service');
      const moduleRef = await Test.createTestingModule({
        providers: [
          ReminderScheduler,
          ScheduledJobs,
          { provide: API_ENV, useValue: { ...env, JOBS_ENABLED: true, RUN_WORKER_IN_PROCESS: true, QUEUE_DRIVER: 'bullmq' } },
          { provide: RemindersService, useValue: { runAll: async () => ({ reminders: 0, escalations: 0, markedOverdue: 0 }) } },
          { provide: IssueCountdownService, useValue: { runAll: async () => [] } },
          // Phase 4 added these two jobs; this opt-in test had not been run since.
          { provide: DepositsService, useValue: { runAllDue: async () => 0 } },
          { provide: ComplianceService, useValue: { nightlyAll: async () => ({}) } },
          // Phase 9: the billing sweep.
          { provide: BillingService, useValue: { sweep: async () => ({ suspended: [] }) } },
          // Deployment: journals' own domains re-checked with the domain provider.
          { provide: PlatformService, useValue: { sweepDomains: async () => 0 } },
        ],
      }).compile();
      const scheduler = moduleRef.get(ReminderScheduler);
      await scheduler.onApplicationBootstrap();
      try {
        for (const queue of ['reminders', 'issue-countdown', 'deposits', 'compliance', 'billing', 'domains']) {
          const keys = await redis.keys(`bull:${queue}:*`);
          expect(keys.some((k) => k.includes('repeat')), queue).toBe(true);
        }
      } finally {
        await scheduler.onApplicationShutdown();
      }
    });
  });
});
