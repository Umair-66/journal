import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ApiEnv } from '@jbi/shared';

export const STRIPE_CLIENT = Symbol('STRIPE_CLIENT');

// The few Stripe calls billing makes, over its REST API (form-encoded
// requests, JSON answers). No SDK: one dependency fewer, and the 14-day
// release-age rule (D-304) never holds a billing fix back. Tests substitute
// a recording client.
export interface StripeClient {
  post<T = Record<string, unknown>>(path: string, form: Record<string, string>): Promise<T>;
  get<T = Record<string, unknown>>(path: string): Promise<T>;
}

export class StripeError extends Error {}

export class HttpStripeClient implements StripeClient {
  constructor(private readonly env: ApiEnv) {}

  private async call<T>(method: 'GET' | 'POST', path: string, form?: Record<string, string>): Promise<T> {
    if (!this.env.STRIPE_SECRET_KEY) throw new StripeError('Stripe is not configured (manual billing)');
    const res = await fetch(new URL(path, this.env.STRIPE_API_URL), {
      method,
      headers: {
        authorization: `Bearer ${this.env.STRIPE_SECRET_KEY}`,
        ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      },
      body: form ? new URLSearchParams(form).toString() : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json()) as T & { error?: { message?: string } };
    if (!res.ok) throw new StripeError(body.error?.message ?? `Stripe answered ${res.status}`);
    return body;
  }

  post<T>(path: string, form: Record<string, string>): Promise<T> {
    return this.call<T>('POST', path, form);
  }

  get<T>(path: string): Promise<T> {
    return this.call<T>('GET', path);
  }
}

// Stripe-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.payload">
// (several v1 values while a secret is being rolled). Refused when no v1
// matches or the timestamp is more than `toleranceSeconds` away, which stops
// a captured event being replayed later.
export function verifyStripeSignature(
  payload: Buffer,
  header: string | undefined,
  secret: string,
  now: Date = new Date(),
  toleranceSeconds = 300,
): boolean {
  if (!header) return false;
  const parts = header.split(',').map((p) => p.trim().split('=', 2) as [string, string]);
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const signatures = parts.filter(([k, v]) => k === 'v1' && v).map(([, v]) => v);
  if (!Number.isFinite(t) || signatures.length === 0) return false;
  if (Math.abs(now.getTime() / 1000 - t) > toleranceSeconds) return false;
  const expected = createHmac('sha256', secret).update(`${t}.`).update(payload).digest();
  return signatures.some((s) => {
    const given = Buffer.from(s, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

// For tests and the mock: a header Stripe would send for this payload.
export function stripeSignatureHeader(payload: string, secret: string, at: Date = new Date()): string {
  const t = Math.floor(at.getTime() / 1000);
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex')}`;
}
