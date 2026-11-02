import { describe, expect, it } from 'vitest';
import type { ApiEnv } from '@jbi/shared';
import type { Database } from '../db/database';
import { stripeSignatureHeader, verifyStripeSignature } from '../platform/stripe';
import { JournalsService, type Journal } from './tenancy';

// Phase 9: how a request finds its journal, and how links reach it.

const jbi = { id: 'j1', slug: 'jbi', primary_domain: 'agriome.org' } as Journal;
const other = { id: 'j2', slug: 'plant-path', primary_domain: 'plant-path.journals.example' } as Journal;

function service(env: Partial<ApiEnv>) {
  const db = {
    one: async (sql: string, params: unknown[]) => {
      const key = String(params[0]);
      if (sql.includes('WHERE slug')) return [jbi, other].find((j) => j.slug === key);
      if (sql.includes('primary_domain = $1')) return [jbi, other].find((j) => j.primary_domain === key);
      return undefined;
    },
  } as unknown as Database;
  return new JournalsService(db, {
    NODE_ENV: 'development',
    PLATFORM_DOMAIN: 'journals.example',
    PLATFORM_HOSTS: 'localhost,127.0.0.1',
    DEFAULT_JOURNAL: '',
    WEB_URL: 'http://localhost:3000',
    ...env,
  } as ApiEnv);
}

describe('JournalsService.resolve', () => {
  it('finds a journal by its domain, ignoring any selector', async () => {
    const s = service({});
    expect(await s.resolve('agriome.org', 'plant-path')).toBe(jbi);
    expect(await s.resolve('PLANT-PATH.journals.example', undefined)).toBe(other);
  });

  it('on a platform host: the selector, else DEFAULT_JOURNAL, else no journal', async () => {
    expect(await service({}).resolve('journals.example', undefined)).toBeNull();
    expect(await service({}).resolve('localhost', 'plant-path')).toBe(other);
    expect(await service({ DEFAULT_JOURNAL: 'jbi' }).resolve('127.0.0.1', undefined)).toBe(jbi);
  });

  it('answers undefined (404) for an unknown host or an unknown selector', async () => {
    expect(await service({}).resolve('elsewhere.example', undefined)).toBeUndefined();
    expect(await service({}).resolve('localhost', 'no-such-journal')).toBeUndefined();
  });
});

describe('JournalsService.link', () => {
  it('uses the journal’s own domain in production', () => {
    expect(service({ NODE_ENV: 'production' }).link(other, '/articles/x')).toBe('https://plant-path.journals.example/articles/x');
  });

  it('names a non-default journal by ?journal= elsewhere, keeping any query and fragment', () => {
    const s = service({ DEFAULT_JOURNAL: 'jbi' });
    expect(s.link(jbi, '/reviews/1')).toBe('http://localhost:3000/reviews/1');
    expect(s.link(other, '/reviews/1')).toBe('http://localhost:3000/reviews/1?journal=plant-path');
    expect(s.link(other, '/reset-password?token=abc')).toBe('http://localhost:3000/reset-password?token=abc&journal=plant-path');
    expect(s.link(other, '/a#b')).toBe('http://localhost:3000/a?journal=plant-path#b');
  });
});

describe('Stripe webhook signatures', () => {
  const secret = 'whsec_test';
  const body = Buffer.from('{"id":"evt_1"}');

  it('accepts a signature Stripe would send, within five minutes', () => {
    const now = new Date('2026-11-02T10:00:00Z');
    expect(verifyStripeSignature(body, stripeSignatureHeader(body.toString(), secret, now), secret, now)).toBe(true);
    expect(verifyStripeSignature(body, stripeSignatureHeader(body.toString(), secret, now), secret, new Date(now.getTime() + 299_000))).toBe(true);
  });

  it('refuses a wrong secret, an altered body, an old timestamp, or no header', () => {
    const now = new Date('2026-11-02T10:00:00Z');
    const header = stripeSignatureHeader(body.toString(), secret, now);
    expect(verifyStripeSignature(body, header, 'whsec_other', now)).toBe(false);
    expect(verifyStripeSignature(Buffer.from('{"id":"evt_2"}'), header, secret, now)).toBe(false);
    expect(verifyStripeSignature(body, header, secret, new Date(now.getTime() + 301_000))).toBe(false);
    expect(verifyStripeSignature(body, undefined, secret, now)).toBe(false);
    expect(verifyStripeSignature(body, 't=abc,v1=00', secret, now)).toBe(false);
  });
});
