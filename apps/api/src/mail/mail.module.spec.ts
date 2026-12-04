import { describe, expect, it } from 'vitest';
import type { ApiEnv } from '@jbi/shared';
import { parseApiEnv } from '../config';
import { smtpOptions } from './mail.module';

// The SMTP relay as configured for each place the api runs.
const base = {
  API_CORS_ORIGIN: 'https://jbi-platform.example',
  WEB_URL: 'https://jbi-platform.example',
  MFA_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
  DATABASE_URL: 'postgres://u:p@db.example:5432/jbi',
  REDIS_URL: 'rediss://default:p@redis.example:6379',
  S3_ENDPOINT: 'https://ref.storage.supabase.co/storage/v1/s3',
  S3_REGION: 'ap-southeast-1',
  S3_ACCESS_KEY_ID: 'k',
  S3_SECRET_ACCESS_KEY: 's',
  S3_BUCKET_PRIVATE: 'jbi-private',
  S3_BUCKET_PUBLIC: 'jbi-public',
  PUBLIC_FILES_URL: 'https://ref.supabase.co/storage/v1/object/public/jbi-public',
  MAIL_FROM: 'noreply@jbi.example',
};

describe('smtpOptions', () => {
  it('Brevo on Render’s free tier: port 2525, STARTTLS required, the SMTP login and key (SMTP_PASS)', () => {
    const env = parseApiEnv({
      ...base,
      NODE_ENV: 'production',
      WEB_PROXY_SECRET: 'x'.repeat(48),
      VERCEL_TOKEN: 't',
      VERCEL_PROJECT_ID: 'prj_1',
      CROSSREF_SANDBOX: 'true',
      SMTP_HOST: 'smtp-relay.brevo.com',
      SMTP_PORT: '2525',
      SMTP_SECURE: 'false',
      SMTP_USER: '8a1b2c001@smtp-brevo.com',
      SMTP_PASS: 'xsmtpsib-key',
    });
    expect(smtpOptions(env)).toMatchObject({
      host: 'smtp-relay.brevo.com',
      port: 2525,
      secure: false,
      requireTLS: true,
      auth: { user: '8a1b2c001@smtp-brevo.com', pass: 'xsmtpsib-key' },
      pool: true,
    });
  });

  it('a relay on 465 starts in TLS; nothing to upgrade', () => {
    const env = { ...base, NODE_ENV: 'production', SMTP_HOST: 'smtp.example', SMTP_PORT: 465, SMTP_SECURE: true } as unknown as ApiEnv;
    expect(smtpOptions(env)).toMatchObject({ secure: true, requireTLS: false });
  });

  it('Mailpit in development: no TLS, no login', () => {
    const env = { ...base, NODE_ENV: 'development', SMTP_HOST: 'localhost', SMTP_PORT: 1025, SMTP_SECURE: false } as unknown as ApiEnv;
    expect(smtpOptions(env)).toMatchObject({ host: 'localhost', port: 1025, secure: false, requireTLS: false, auth: undefined });
  });
});
