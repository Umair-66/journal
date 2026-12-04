import { describe, expect, it } from 'vitest';
import { parseApiEnv } from './config';

const valid = {
  API_CORS_ORIGIN: 'http://localhost:3000',
  WEB_URL: 'http://localhost:3000',
  MFA_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
  DATABASE_URL: 'postgres://jbi:jbi@localhost:5432/jbi',
  REDIS_URL: 'redis://localhost:6379',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_REGION: 'us-east-1',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_BUCKET_PRIVATE: 'jbi-private',
  S3_BUCKET_PUBLIC: 'jbi-public',
  PUBLIC_FILES_URL: 'http://localhost:9000/jbi-public',
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  MAIL_FROM: 'noreply@jbi.example',
};

describe('parseApiEnv', () => {
  it('applies defaults', () => {
    const env = parseApiEnv(valid);
    expect(env.API_PORT).toBe(4000);
    expect(env.SMTP_PORT).toBe(1025);
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
    expect(env.JOBS_ENABLED).toBe(true);
    // An api process runs no jobs unless told to (one worker per deployment).
    expect(env.RUN_WORKER_IN_PROCESS).toBe(false);
  });

  it('rejects an MFA key that is not 32 bytes', () => {
    expect(() => parseApiEnv({ ...valid, MFA_ENCRYPTION_KEY: 'c2hvcnQ=' })).toThrow(/MFA_ENCRYPTION_KEY/);
  });

  it('names every missing variable', () => {
    const { DATABASE_URL: _db, REDIS_URL: _redis, ...rest } = valid;
    expect(() => parseApiEnv(rest)).toThrow(/DATABASE_URL[\s\S]*REDIS_URL/);
  });
});
