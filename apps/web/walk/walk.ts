import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Browser, Page } from '@playwright/test';
import { totp } from '../e2e/helpers';

// The manual walk-through (TEST_REPORT.md): every flow a real user would take,
// in the browser, against the running local stack. Each step is recorded
// (PASS / FAIL / FIXED) with a screenshot of the page it ended on.

export const WEB = process.env.WEB ?? 'http://localhost:3000';
export const API = process.env.API ?? 'http://localhost:4000';
export const MAILPIT = 'http://localhost:8025/api/v1';
export const PASS = 'beta demo passphrase 2026';
export const ROOT = resolve(__dirname, '../../..');
export const SHOTS = resolve(ROOT, 'test-screenshots');
const RESULTS = resolve(SHOTS, 'results.jsonl');
const STATE = resolve(SHOTS, 'state.json');
mkdirSync(SHOTS, { recursive: true });

export function sql(query: string): string {
  return execFileSync('docker', ['compose', 'exec', '-T', 'postgres', 'psql', '-U', 'jbi', '-d', 'jbi', '-Atc', query], { cwd: ROOT, encoding: 'utf8' }).trim();
}

// The seeded beta accounts (scripts/seed-beta.ts): the newest run.
export function seed() {
  const run = sql(`SELECT substring(email from '\\.(\\d+)@') FROM users WHERE email LIKE 'test.author-a.%@beta-test.invalid' ORDER BY created_at DESC LIMIT 1`);
  const e = (who: string) => `test.${who}.${run}@beta-test.invalid`;
  return {
    run,
    eic: e('editor-in-chief'),
    editor: e('section-editor-2'),
    reviewer: e('reviewer-01'),
    reviewer2: e('reviewer-02'),
    author: e('author-a'),
    admin: 'admin@beta-test.invalid',
    platform: 'platform@beta-test.invalid',
  };
}

// Shared between the flow files, which run in order.
export function state<T extends Record<string, unknown>>(): T {
  return (existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {}) as T;
}
export function save(patch: Record<string, unknown>) {
  writeFileSync(STATE, JSON.stringify({ ...state(), ...patch }, null, 2));
}

let n = 0;
// Records a step: a screenshot of the page, then the result line.
export async function step(flow: string, name: string, page: Page | null, fn: () => Promise<string | void>) {
  const file = `${flow}-${String(++n).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 50)}.png`;
  let result = 'PASS';
  let note: string;
  try {
    note = (await fn()) ?? '';
  } catch (error) {
    result = 'FAIL';
    note = (error as Error).message.split('\n').slice(0, 3).join(' ').slice(0, 400);
  }
  let shot = '';
  if (page && !page.isClosed()) {
    try {
      await page.screenshot({ path: resolve(SHOTS, file), fullPage: true });
      shot = `test-screenshots/${file}`;
    } catch {
      // the page may have navigated away
    }
  }
  appendFileSync(RESULTS, `${JSON.stringify({ flow, step: name, result, shot, note, at: new Date().toISOString() })}\n`);
  if (result === 'FAIL') console.log(`FAIL ${flow} / ${name}: ${note}`);
  return result === 'PASS';
}

// A TOTP code for a staff account. Accounts this walk enrols keep their
// secret in the state; others come from the dev script.
export function code(email: string): string {
  const secrets = (state<{ secrets?: Record<string, string> }>().secrets ?? {}) as Record<string, string>;
  if (secrets[email]) return totp(secrets[email]);
  const out = execFileSync('pnpm', ['-s', '--filter', '@jbi/api', 'totp', '--email', email], { cwd: ROOT, encoding: 'utf8', shell: true });
  return out.match(/\d{6}/g)!.at(-1)!;
}

// A fresh context per role, signed in; staff pass MFA (enrolling on first use).
export async function as(browser: Browser, email: string, opts: { journal?: string; host?: string } = {}): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const base = opts.host ? `http://${opts.host}:3000` : WEB;
  await page.goto(`${base}/login${opts.journal ? `?journal=${opts.journal}` : ''}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASS);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
  if (page.url().includes('/mfa')) {
    const setup = page.getByRole('button', { name: 'Set up an authenticator app' });
    if (await setup.isVisible().catch(() => false)) {
      await setup.click();
      const secret = (await page.locator('code').first().textContent())!.trim();
      const s = state<{ secrets?: Record<string, string> }>();
      save({ secrets: { ...(s.secrets ?? {}), [email]: secret } });
    }
    await page.getByLabel('6-digit code').fill(code(email));
    await page.getByRole('button', { name: /Verify|Turn on two-factor authentication/ }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/mfa'), { timeout: 30_000 });
  }
  return page;
}

// The api, called with a page's own session cookie (what the browser holds).
export async function apiAs(page: Page, path: string, init: { method?: string; body?: unknown; journal?: string; base?: string } = {}) {
  const base = init.base ?? WEB;
  const res = await page.request.fetch(`${base}/api${path}`, {
    method: init.method ?? 'GET',
    headers: { 'x-jbi-csrf': '1', origin: base, ...(init.journal ? { 'x-journal': init.journal } : {}) },
    data: init.body,
  });
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status(), json, text };
}

export async function mail(to: string, subject: string): Promise<{ text: string; link: string }> {
  for (let i = 0; i < 60; i++) {
    const list = (await (await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${to} subject:"${subject}"`)}`)).json()) as { messages: { ID: string }[] };
    if (list.messages[0]) {
      const msg = (await (await fetch(`${MAILPIT}/message/${list.messages[0].ID}`)).json()) as { Text: string };
      return { text: msg.Text, link: msg.Text.match(/https?:\/\/\S+/)?.[0] ?? '' };
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No mail "${subject}" to ${to}`);
}

export const local = (link: string) => link.replace(/^https?:\/\/[^/]+/, WEB);

// Every key in a JSON value, at any depth, and every string value.
export function walkJson(value: unknown, keys = new Set<string>(), strings: string[] = []) {
  if (Array.isArray(value)) for (const v of value) walkJson(v, keys, strings);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      keys.add(k);
      walkJson(v, keys, strings);
    }
  } else if (typeof value === 'string') strings.push(value);
  return { keys, strings };
}

// ORCID iDs with a valid check digit.
export function orcid(): string {
  const body = `0000000${String(30_000_000 + Math.floor(Math.random() * 69_000_000)).padStart(8, '0')}`.slice(-15);
  let total = 0;
  for (const c of body) total = (total + Number(c)) * 2;
  const r = (12 - (total % 11)) % 11;
  return (body + (r === 10 ? 'X' : String(r))).match(/.{4}/g)!.join('-');
}
