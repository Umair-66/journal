import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Runs in every test worker before any test file. Points the api at the test
// database and fills in anything .env would normally provide (CI has no .env).
const rootEnv = resolve(__dirname, '../../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const defaults: Record<string, string> = {
  NODE_ENV: 'test',
  API_CORS_ORIGIN: 'http://localhost:3000',
  WEB_URL: 'http://localhost:3000',
  REDIS_URL: 'redis://localhost:6379',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_REGION: 'us-east-1',
  S3_ACCESS_KEY_ID: 'test',
  S3_SECRET_ACCESS_KEY: 'test-secret',
  S3_BUCKET_PRIVATE: 'jbi-private',
  S3_BUCKET_PUBLIC: 'jbi-public',
  PUBLIC_FILES_URL: 'http://files.test/jbi-public',
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  MAIL_FROM: 'noreply@jbi.example',
  MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
};
for (const [key, value] of Object.entries(defaults)) process.env[key] ??= value;

process.env.NODE_ENV = 'test';
process.env.JOBS_ENABLED = 'false';
// The sender the suite asserts, whatever a developer's .env says.
process.env.MAIL_FROM = 'noreply@jbi.example';
// Phase 9: the test client calls 127.0.0.1, a platform host; requests that
// name no journal are JBI's, as they were before there were others.
process.env.DEFAULT_JOURNAL = 'jbi';
process.env.PLATFORM_DOMAIN = 'platform.test';
process.env.PLATFORM_HOSTS = 'localhost,127.0.0.1';
delete process.env.STRIPE_SECRET_KEY;
delete process.env.STRIPE_WEBHOOK_SECRET;
// Never Vercel's real api from a test: test/domains-vercel.spec.ts points
// VERCEL_API_URL at a mock and sets its own token.
delete process.env.VERCEL_TOKEN;
delete process.env.VERCEL_PROJECT_ID;
delete process.env.VERCEL_TEAM_ID;
process.env.VERCEL_API_URL = 'http://127.0.0.1:9';
// The deployment settings start off; the suites that test them set them.
delete process.env.WEB_PROXY_SECRET;
delete process.env.DOMAIN_PROVIDER;
delete process.env.COOKIE_SAMESITE;
delete process.env.COOKIE_DOMAIN;
// Most suites publish without depositing; test/deposits.spec.ts and
// test/compliance.spec.ts turn the deposit checks on.
process.env.PUBLISH_GATE_SKIP_DEPOSITS = 'true';
// The suite signs in hundreds of times from one address; test/rate-limit.spec.ts
// turns the limits on.
process.env.RATE_LIMIT_ENABLED = 'false';
// Mail retries back off from 1 s in service; a few ms here.
process.env.MAIL_BACKOFF_MS ??= '5';
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
