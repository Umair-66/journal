import { describe, expect, it } from 'vitest';
import { parseApiEnv } from './config';

const valid = {
  API_CORS_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: 'postgres://agriome:agriome@localhost:5432/agriome',
  REDIS_URL: 'redis://localhost:6379',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_REGION: 'us-east-1',
  S3_ACCESS_KEY_ID: 'key',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_BUCKET_PRIVATE: 'agriome-private',
  S3_BUCKET_PUBLIC: 'agriome-public',
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  MAIL_FROM: 'noreply@agriome.org',
};

describe('parseApiEnv', () => {
  it('applies defaults', () => {
    const env = parseApiEnv(valid);
    expect(env.API_PORT).toBe(4000);
    expect(env.SMTP_PORT).toBe(1025);
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
  });

  it('names every missing variable', () => {
    const { DATABASE_URL: _db, REDIS_URL: _redis, ...rest } = valid;
    expect(() => parseApiEnv(rest)).toThrow(/DATABASE_URL[\s\S]*REDIS_URL/);
  });
});
