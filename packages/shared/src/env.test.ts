import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { apiEnvSchema, webEnvSchema } from './env';

function readEnvExample(): Record<string, string> {
  const text = readFileSync(resolve(__dirname, '../../../.env.example'), 'utf8');
  const vars: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (match?.[1] !== undefined) vars[match[1]] = match[2] ?? '';
  }
  return vars;
}

describe('.env.example', () => {
  const example = readEnvExample();

  it('satisfies the api env schema', () => {
    expect(apiEnvSchema.safeParse(example).success).toBe(true);
  });

  it('satisfies the web env schema', () => {
    expect(webEnvSchema.safeParse(example).success).toBe(true);
  });

  it('declares every variable the schemas know about', () => {
    const declared = new Set(Object.keys(example));
    const required = [
      ...Object.keys(apiEnvSchema.shape),
      ...Object.keys(webEnvSchema.shape),
    ];
    expect(required.filter((key) => !declared.has(key))).toEqual([]);
  });
});

describe('apiEnvSchema', () => {
  it('refuses to run production with rate limits off, deposit checks skipped, or Crossref production outside production', () => {
    const base = readEnvExample();
    expect(apiEnvSchema.safeParse({ ...base, NODE_ENV: 'production', PUBLISH_GATE_SKIP_DEPOSITS: 'false', RATE_LIMIT_ENABLED: 'false' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ ...base, NODE_ENV: 'production', PUBLISH_GATE_SKIP_DEPOSITS: 'true' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ ...base, NODE_ENV: 'development', CROSSREF_SANDBOX: 'false' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ ...base, NODE_ENV: 'production', PUBLISH_GATE_SKIP_DEPOSITS: 'false', CROSSREF_SANDBOX: 'false', SMTP_ENABLED: 'false' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ ...base, NODE_ENV: 'development', SMTP_ENABLED: 'false' }).success).toBe(true);
    expect(apiEnvSchema.safeParse({ ...base, NODE_ENV: 'production', PUBLISH_GATE_SKIP_DEPOSITS: 'false', CROSSREF_SANDBOX: 'false' }).success).toBe(true);
  });

  it('rejects a missing DATABASE_URL', () => {
    const { DATABASE_URL: _omitted, ...rest } = readEnvExample();
    expect(apiEnvSchema.safeParse(rest).success).toBe(false);
  });

  it('parses boolean strings', () => {
    const env = apiEnvSchema.parse({ ...readEnvExample(), SMTP_SECURE: 'true' });
    expect(env.SMTP_SECURE).toBe(true);
  });
});
