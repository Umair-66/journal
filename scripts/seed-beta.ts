// Seeds a beta (staging) journal with test people and manuscripts for the
// Phase 6 dry run. Every row it creates is marked is_test = true, and every
// name says it is a test, so nobody mistakes it for a real editor or paper;
// scripts/wipe-beta.ts removes exactly these rows.
//
//   apps/api/node_modules/.bin/tsx scripts/seed-beta.ts --password '<shared passphrase>'
//
// Creates 8 board users (an Editor-in-Chief and a section editor for each of
// the seven sections), 20 reviewers, 2 test authors and 5 manuscripts
// submitted through the running api (API_URL), so they pass the real wizard,
// scrubber and storage. Users sign in with --password; staff enrol in MFA at
// first sign-in as usual. Refused against the production site.

import { randomInt } from 'node:crypto';
import { parseArgs } from 'node:util';
import { CSRF_HEADER, PASSWORD_MIN_LENGTH, SUBMISSION_CHECKLIST } from '../packages/shared/src';
import { makeDocx, PDF_BYTES } from '../apps/api/test/docx';
import { hashPassword } from '../apps/api/src/auth/crypto';
import { loadRootEnvFile } from '../apps/api/src/config';
import { pg } from '../apps/api/src/scripts/deps';


export const TEST_DOMAIN = 'beta-test.invalid';
export const PRODUCTION_HOSTS = ['agriome.org', 'www.agriome.org'];

// ISO 7064 11,2, as ORCID computes its check character.
function checkDigit(base: string): string {
  let total = 0;
  for (const d of base) total = (total + Number(d)) * 2;
  const r = (12 - (total % 11)) % 11;
  return r === 10 ? 'X' : String(r);
}

function testOrcid(): string {
  // 0000-0009-…: outside the ranges ORCID issues, so it passes validation
  // (valid check character) without colliding with a real researcher.
  const base = `00000009${String(randomInt(0, 1e7)).padStart(7, '0')}`;
  const id = base + checkDigit(base);
  return `${id.slice(0, 4)}-${id.slice(4, 8)}-${id.slice(8, 12)}-${id.slice(12)}`;
}

const SECTIONS = [
  'molecular-biology-genetics',
  'agricultural-plant-sciences',
  'environmental-science-sustainability',
  'microbiology-infectious-diseases',
  'biotechnology-bioengineering',
  'biomedical-science-diagnostics',
  'public-health-surveillance',
];

const INTERESTS = [
  ['wheat genetics', 'GWAS'],
  ['rice breeding', 'germplasm'],
  ['drought tolerance', 'heat stress'],
  ['soil fertility', 'micronutrients'],
  ['CRISPR', 'transgenics'],
  ['plant pathology', 'IPM'],
  ['postharvest physiology', 'mango'],
];

// Each in a subject area that fits it, with one of that area's sub-topics.
const MANUSCRIPTS = [
  { section: 'agricultural-plant-sciences', subtopic: 'Plant genetics, genomics, and molecular breeding', title: '[TEST] Fictional heat tolerance loci in an imaginary wheat panel', keywords: ['test', 'wheat', 'GWAS'] },
  { section: 'agricultural-plant-sciences', subtopic: 'Plant responses to drought, salinity, heavy metals, and other environmental stresses', title: '[TEST] Invented root traits under simulated drought', keywords: ['test', 'drought', 'roots'] },
  { section: 'microbiology-infectious-diseases', subtopic: 'Pathogen detection, characterization, and surveillance', title: '[TEST] A made-up survey of rust in demonstration plots', keywords: ['test', 'rust', 'survey'] },
  { section: 'environmental-science-sustainability', subtopic: 'Soil biology, soil health, and nutrient cycling', title: '[TEST] Placeholder zinc trial on sample soils', keywords: ['test', 'zinc', 'soil'] },
  { section: 'agricultural-plant-sciences', subtopic: 'Crop physiology, growth, development, and productivity', title: '[TEST] Mock shelf-life study of demonstration mangoes', keywords: ['test', 'mango', 'shelf life'] },
];

export interface SeedResult {
  board: string[];
  reviewers: string[];
  authors: string[];
  manuscripts: string[];
}

export async function seedBeta(options: { databaseUrl: string; apiUrl: string; webUrl: string; password: string }): Promise<SeedResult> {
  const { password, apiUrl } = options;
  if (password.length < PASSWORD_MIN_LENGTH) throw new Error(`--password must be at least ${PASSWORD_MIN_LENGTH} characters`);
  const web = new URL(options.webUrl);
  if (PRODUCTION_HOSTS.includes(web.hostname)) throw new Error(`Refusing to seed test data on the production site (${web.hostname}).`);

  const db = new pg.Pool({ connectionString: options.databaseUrl });
  // Phase 9: the beta seeds JBI, the first journal.
  const journalId = (await db.query<{ id: string }>(`SELECT id FROM journals WHERE slug = 'jbi'`)).rows[0]?.id;
  if (!journalId) throw new Error('No journal "jbi": run pnpm db:migrate first.');
  const hash = await hashPassword(password);
  const run = String(Date.now()).slice(-6);

  async function user(given: string, family: string, roles: { role: string; section?: string }[], interests: string[] | null = null) {
    const email = `${given}.${family}.${run}@${TEST_DOMAIN}`.toLowerCase().replace(/[^a-z0-9.@-]/g, '');
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, given_name, family_name, affiliation, country, orcid, degrees,
                          reviewing_interests, email_verified_at, is_test)
       VALUES ($1, $2, $3, $4, 'Test University (beta)', 'PK', $5, $6, $7, now(), true) RETURNING id`,
      [email, hash, given, family, testOrcid(), roles.some((r) => r.role !== 'reviewer' && r.role !== 'author') ? 'PhD (test)' : null, interests],
    );
    const id = rows[0]!.id;
    for (const r of roles) {
      await db.query(
        `INSERT INTO user_roles (journal_id, user_id, role, section_id)
         VALUES ($4, $1, $2, (SELECT id FROM sections WHERE slug = $3 AND journal_id = $4))`,
        [id, r.role, r.section ?? null, journalId],
      );
    }
    return { id, email, given, family };
  }

  const board = [await user('Test', 'Editor-in-Chief', [{ role: 'editor_in_chief' }])];
  for (const [i, section] of SECTIONS.entries()) board.push(await user('Test', `Section-Editor-${i + 1}`, [{ role: 'section_editor', section }]));
  const reviewers = [];
  for (let i = 1; i <= 20; i++) reviewers.push(await user('Test', `Reviewer-${String(i).padStart(2, '0')}`, [{ role: 'reviewer' }], INTERESTS[(i - 1) % INTERESTS.length]!));
  const authors = [await user('Test', 'Author-A', [{ role: 'author' }]), await user('Test', 'Author-B', [{ role: 'author' }])];

  // Manuscripts go through the api, as an author would submit them.
  const submitted: string[] = [];
  for (const [i, m] of MANUSCRIPTS.entries()) {
    const author = authors[i % authors.length]!;
    const cookie = await login(apiUrl, author.email, password);
    const call = (path: string, init: RequestInit = {}) => fetch(`${apiUrl}${path}`, { ...init, headers: { cookie, [CSRF_HEADER]: '1', ...(init.headers ?? {}) } });
    const json = (body: unknown) => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

    const section = (await db.query<{ id: number }>('SELECT id FROM sections WHERE slug = $1', [m.section])).rows[0]!.id;
    const created = await expectOk(call('/submissions', { method: 'POST', ...json({ section_id: section, subtopic: m.subtopic, article_type: 'research_article' }) }));
    const id = ((await created.json()) as { id: string }).id;
    await expectOk(
      call(`/submissions/${id}/metadata`, {
        method: 'PUT',
        ...json({
          title: m.title,
          abstract: 'TEST DATA — this manuscript is fictional and exists only to exercise the beta workflow. It will be deleted before launch.',
          keywords: m.keywords,
          contributors: [
            { given_name: author.given, family_name: author.family, email: author.email, affiliation: 'Test University (beta)', country: 'PK', orcid: testOrcid(), is_corresponding: true },
          ],
        }),
      }),
    );
    for (const [kind, file, name, type] of [
      ['manuscript_anonymised', await makeDocx({ author: 'Test Author', body: 'TEST MANUSCRIPT — fictional content.' }), 'manuscript.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['title_page', PDF_BYTES, 'title-page.pdf', 'application/pdf'],
    ] as const) {
      const form = new FormData();
      form.set('kind', kind);
      form.set('file', new Blob([new Uint8Array(file)], { type }), name);
      await expectOk(call(`/submissions/${id}/files`, { method: 'POST', body: form }));
    }
    await expectOk(
      call(`/submissions/${id}/declarations`, {
        method: 'PUT',
        ...json({
          cover_letter: 'TEST — fictional submission for the beta.',
          conflict_statement: 'TEST — none.',
          funding_statement: 'TEST — none.',
          data_statement: 'TEST — no data.',
          ethics_approval: 'TEST — not applicable.',
          biosafety_approval: 'TEST — not applicable.',
          ai_disclosure: 'TEST — none.',
        }),
      }),
    );
    const checklist = Object.fromEntries(Object.keys(SUBMISSION_CHECKLIST).map((k) => [k, true]));
    const done = await expectOk(call(`/submissions/${id}/submit`, { method: 'POST', ...json({ checklist }) }));
    await db.query('UPDATE submissions SET is_test = true WHERE id = $1', [id]);
    submitted.push(((await done.json()) as { reference: string }).reference);
  }

  await db.end();
  return { board: board.map((u) => u.email), reviewers: reviewers.map((u) => u.email), authors: authors.map((u) => u.email), manuscripts: submitted };
}

async function main(): Promise<void> {
  loadRootEnvFile();
  const { values } = parseArgs({ options: { password: { type: 'string' } } });
  const result = await seedBeta({
    databaseUrl: process.env.DATABASE_URL ?? '',
    apiUrl: process.env.API_URL ?? `http://localhost:${process.env.API_PORT ?? 4000}`,
    webUrl: process.env.WEB_URL ?? '',
    password: values.password ?? '',
  });
  console.log(`seeded: ${result.board.length} board users, ${result.reviewers.length} reviewers, ${result.authors.length} authors, ${result.manuscripts.length} manuscripts (${result.manuscripts.join(', ')})`);
  console.log(`every test account is at @${TEST_DOMAIN}; remove them all with scripts/wipe-beta.ts`);
}

async function login(apiUrl: string, email: string, password: string): Promise<string> {
  const res = await expectOk(fetch(`${apiUrl}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) }));
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  if (!cookie) throw new Error('no session cookie from /auth/login');
  return cookie;
}

async function expectOk(p: Promise<Response>): Promise<Response> {
  const res = await p;
  if (!res.ok) throw new Error(`${res.url} answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res;
}

if (typeof require !== 'undefined' && require.main === module) main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
