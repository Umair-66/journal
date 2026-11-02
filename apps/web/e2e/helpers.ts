import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';

// Shared pieces of the browser suite (DELIVERY_PLAN 5, end-to-end). It runs
// against the local stack: web on WEB (3000), api on API (4000), Mailpit.

export const WEB = process.env.WEB ?? 'http://localhost:3000';
export const API = process.env.API ?? 'http://localhost:4000';
export const MAILPIT = process.env.MAILPIT_API ?? 'http://localhost:8025/api/v1';
export const PASSWORD = 'browser test passphrase for jbi';
export const WHY = 'Recorded by the end-to-end browser suite.';
export const RUN = Date.now().toString(36);
export const at = (who: string) => `${who}-${RUN}@e2e.example`;

// ORCID iDs with a valid check digit, from a block of seeds per run.
const SEED = 20_000_000 + Math.floor(Math.random() * 70_000) * 1000;
let next = 0;
export function orcid(): string {
  const body = `0000000${String(SEED + next++).padStart(8, '0')}`.slice(-15);
  let total = 0;
  for (const c of body) total = (total + Number(c)) * 2;
  const r = (12 - (total % 11)) % 11;
  return (body + (r === 10 ? 'X' : String(r))).match(/.{4}/g)!.join('-');
}

// Staff and reviewers are created as an operator would, with the CLI.
export function createUser(email: string, family: string, roles: string[], extra: string[] = []) {
  execFileSync(
    process.execPath,
    ['--import', 'tsx', resolve(__dirname, '../../api/src/scripts/create-user.ts'), '--email', email, '--password', PASSWORD, '--given', 'E2E', '--family', family, '--orcid', orcid(), '--affiliation', `E2E Institute ${family}`, ...roles.flatMap((r) => ['--role', r]), ...extra],
    { cwd: resolve(__dirname, '../../api'), stdio: 'pipe' },
  );
}

// RFC 6238 TOTP (SHA-1, 6 digits, 30 s), as authenticator apps compute it.
export function totp(secret: string, now = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / 30)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  const n = ((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
  return n;
}

// The newest link in a Mailpit message to `to` whose subject contains `subject`.
export async function mailLink(to: string, subject: string): Promise<string> {
  for (let i = 0; i < 60; i++) {
    const list = (await (await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${to} subject:"${subject}"`)}`)).json()) as { messages: { ID: string }[] };
    if (list.messages[0]) {
      const msg = (await (await fetch(`${MAILPIT}/message/${list.messages[0].ID}`)).json()) as { Text: string };
      return msg.Text.match(/https?:\/\/\S+/)![0];
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No mail "${subject}" to ${to}`);
}

export async function mailCount(to: string, subject: string): Promise<number> {
  const list = (await (await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${to} subject:"${subject}"`)}`)).json()) as { messages: unknown[] };
  return list.messages.length;
}

// A card on a page: the div around the h2 with this title.
export const card = (page: Page, title: string | RegExp) => page.getByRole('heading', { name: title }).first().locator('..');

export async function signIn(page: Page, email: string) {
  await page.goto(`${WEB}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

// Staff sign in, then pass MFA: enrol on first use (the key is shown on the
// page), verify afterwards. Returns the secret for later sign-ins.
export async function signInStaff(page: Page, email: string, secret?: string): Promise<string> {
  await signIn(page, email);
  await page.waitForURL(/\/mfa/);
  if (!secret) {
    await page.getByRole('button', { name: 'Set up an authenticator app' }).click();
    secret = (await page.locator('code').first().textContent())!.trim();
  }
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: /Verify|Turn on two-factor authentication/ }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/mfa'));
  return secret;
}

// An api session for staff steps the browser suite does not exercise
// (production rounds, issue assembly), as in apps/api/src/scripts/demo-e2e.ts.
export class ApiSession {
  private cookie = '';
  async call<T = unknown>(method: string, path: string, body?: unknown, form?: FormData): Promise<T> {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    }).catch((error: Error) => {
      throw new Error(`${method} ${path}: ${error.message} (${String((error.cause as Error | undefined)?.message ?? '')})`, { cause: error });
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0]!;
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
    return (text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as T;
  }
  secret?: string;
  // Staff roles need MFA: enrol on first use, verify afterwards.
  async login(email: string, secret?: string) {
    const me = await this.call<{ mfa_required: boolean; mfa_enabled: boolean }>('POST', '/auth/login', { email, password: PASSWORD });
    if (me.mfa_required) {
      if (!me.mfa_enabled) {
        const setup = await this.call<{ secret: string }>('POST', '/auth/mfa/setup');
        this.secret = setup.secret;
        await this.call('POST', '/auth/mfa/enable', { code: totp(setup.secret) });
      } else {
        if (!secret) throw new Error(`${email} has MFA and no secret was given`);
        this.secret = secret;
        await this.call('POST', '/auth/mfa/verify', { code: totp(secret) });
      }
    }
    return this;
  }
}

// Fields go before the file, as the web form sends them: the api reads them
// before the file stream.
export function upload(bytes: Uint8Array, name: string, fields: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', new Blob([new Uint8Array(bytes)]), name);
  return form;
}

