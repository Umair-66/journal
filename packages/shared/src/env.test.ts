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
  it('refuses production without the web proxy secret; runs Vercel domains without credentials (recorded, not attached)', () => {
    const base = { ...readEnvExample(), NODE_ENV: 'production', PUBLISH_GATE_SKIP_DEPOSITS: 'false', CROSSREF_SANDBOX: 'false' };
    const vercel = { VERCEL_TOKEN: 'tok', VERCEL_PROJECT_ID: 'prj_1' };
    expect(apiEnvSchema.safeParse({ ...base, ...vercel, WEB_PROXY_SECRET: '' }).success).toBe(false);
    expect(apiEnvSchema.safeParse({ ...base, ...vercel, WEB_PROXY_SECRET: 'short' }).success).toBe(false);
    // The free deployment: no domains of its own yet, no Vercel token.
    expect(apiEnvSchema.safeParse({ ...base, WEB_PROXY_SECRET: 'x'.repeat(32), DOMAIN_PROVIDER: 'vercel' }).success).toBe(true);
    expect(apiEnvSchema.safeParse({ ...base, WEB_PROXY_SECRET: 'x'.repeat(32), VERCEL_TOKEN: 'tok' }).success).toBe(false); // no project
    expect(apiEnvSchema.safeParse({ ...base, WEB_PROXY_SECRET: 'x'.repeat(32), DOMAIN_PROVIDER: 'caddy' }).success).toBe(true);
    expect(apiEnvSchema.safeParse({ ...base, ...vercel, WEB_PROXY_SECRET: 'x'.repeat(32) }).success).toBe(true);
    // While rotating: the new and the old, each long enough.
    expect(apiEnvSchema.safeParse({ ...base, ...vercel, WEB_PROXY_SECRET: `${'n'.repeat(32)},${'o'.repeat(32)}` }).success).toBe(true);
    expect(apiEnvSchema.safeParse({ ...base, ...vercel, WEB_PROXY_SECRET: `${'n'.repeat(32)},short` }).success).toBe(false);
  });

  it('takes a cookie domain only when it is a domain', () => {
    expect(apiEnvSchema.parse({ ...readEnvExample(), COOKIE_DOMAIN: '.jbi-platform.example' }).COOKIE_DOMAIN).toBe('.jbi-platform.example');
    expect(apiEnvSchema.parse({ ...readEnvExample(), COOKIE_DOMAIN: '' }).COOKIE_DOMAIN).toBeUndefined();
    expect(apiEnvSchema.safeParse({ ...readEnvExample(), COOKIE_DOMAIN: 'https://x.example' }).success).toBe(false);
  });

  it('refuses to run production with rate limits off, deposit checks skipped, or Crossref production outside production', () => {
    const base = { ...readEnvExample(), WEB_PROXY_SECRET: 'x'.repeat(32), VERCEL_TOKEN: 'tok', VERCEL_PROJECT_ID: 'prj_1' };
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
