// Load test (DELIVERY_PLAN 5, hardening): 50 authors submitting at once, then
// 50 reviewers reviewing at once, with anonymous readers on the public site
// throughout. The expected ceiling is 30 concurrent users; 50 is the margin.
// Development only, against the compose stack and a running api.
//
//   pnpm --filter @jbi/api load:test
//
// The api must run with RATE_LIMIT_ENABLED=false: every simulated user comes
// from this one machine's address, so per-address limits would measure the
// limiter, not the system. Environment: API (default http://localhost:4000),
// USERS (default 50), READERS (default 20).
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import { authenticator } from 'otplib';
import { SUBMISSION_CHECKLIST } from '@jbi/shared';
import { loadRootEnvFile } from '../config';

loadRootEnvFile();
if (process.env.NODE_ENV === 'production') throw new Error('Not in production');

const API = process.env.API ?? 'http://localhost:4000';
const USERS = Number(process.env.USERS ?? 50);
const READERS = Number(process.env.READERS ?? 20);
const PASSWORD = 'load test passphrase for jbi';
const RUN = Date.now().toString(36);
// ORCID iDs are unique: each run takes its own block of seeds.
const SEED = 10_000_000 + Math.floor(Math.random() * 80_000) * 1000;
const run = promisify(execFile);

// ------------------------------------------------------------ measuring

const samples = new Map<string, number[]>();
const failures: string[] = [];

async function timed<T>(op: string, fn: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await fn();
  } finally {
    const list = samples.get(op) ?? [];
    list.push(performance.now() - start);
    samples.set(op, list);
  }
}

function pct(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!;
}

function report(): string {
  const rows = [...samples.entries()].map(([op, ms]) => {
    const s = [...ms].sort((a, b) => a - b);
    return `| ${op} | ${s.length} | ${pct(s, 50).toFixed(0)} | ${pct(s, 95).toFixed(0)} | ${s.at(-1)!.toFixed(0)} |`;
  });
  return ['| Operation | Requests | p50 ms | p95 ms | max ms |', '| --- | ---: | ---: | ---: | ---: |', ...rows].join('\n');
}

// ------------------------------------------------------------- sessions

class Session {
  private cookie = '';
  constructor(readonly name: string) {}

  async call<T = unknown>(op: string, method: string, path: string, body?: unknown, form?: FormData): Promise<T> {
    return timed(op, async () => {
      const res = await fetch(`${API}${path}`, {
        method,
        headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
      });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) this.cookie = setCookie.split(';')[0]!;
      const text = await res.text();
      if (!res.ok) throw new Error(`${this.name}: ${method} ${path} → ${res.status} ${text.slice(0, 200)}`);
      return (text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as T;
    });
  }

  async login(email: string, mfa?: { secret?: string }) {
    const me = await this.call<{ mfa_required: boolean; mfa_enabled: boolean }>('login', 'POST', '/auth/login', { email, password: PASSWORD });
    if (me.mfa_required && mfa) {
      if (!me.mfa_enabled) {
        const setup = await this.call<{ secret: string }>('mfa', 'POST', '/auth/mfa/setup', {});
        mfa.secret = setup.secret;
        await this.call('mfa', 'POST', '/auth/mfa/enable', { code: authenticator.generate(setup.secret) });
      } else {
        await this.call('mfa', 'POST', '/auth/mfa/verify', { code: authenticator.generate(mfa.secret!) });
      }
    }
    return this;
  }
}

function orcid(seed: number): string {
  const body = `0000000${String(seed).padStart(8, '0')}`.slice(-15);
  let total = 0;
  for (const c of body) total = (total + Number(c)) * 2;
  const r = (12 - (total % 11)) % 11;
  return (body + (r === 10 ? 'X' : String(r))).match(/.{4}/g)!.join('-');
}

async function createUser(email: string, family: string, seed: number, roles: string[], extra: string[] = []) {
  await run(
    process.execPath,
    ['--import', 'tsx', resolve(__dirname, 'create-user.ts'), '--email', email, '--password', PASSWORD, '--given', 'Load', '--family', family, '--orcid', orcid(seed), '--affiliation', `Institute ${seed}`, ...roles.flatMap((r) => ['--role', r]), ...extra],
    { cwd: resolve(__dirname, '../..') },
  );
}

// Run fn over items with at most `limit` at a time.
async function pool<T>(items: T[], limit: number, fn: (item: T, i: number) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < items.length) {
      const i = next++;
      await fn(items[i]!, i);
    }
  }));
}

async function docx(text: string): Promise<Blob> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>');
  zip.file('docProps/core.xml', '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Load Author</dc:creator></cp:coreProperties>');
  // About 60 KB of body text, so the scrubber has something to parse.
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${`<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`.repeat(600)}</w:body></w:document>`);
  return new Blob([new Uint8Array(await zip.generateAsync({ type: 'nodebuffer' }))]);
}

const PDF = new Blob([new TextEncoder().encode('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')]);

function upload(file: Blob, name: string, fields: Record<string, string>): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', file, name);
  return form;
}

// Anonymous readers on the public site until `stop` resolves.
async function readers(stop: { done: boolean }) {
  const paths = ['/public/site', '/public/home', '/public/issues', '/public/pages/aims-and-scope', '/public/search?q=wheat'];
  await Promise.all(Array.from({ length: READERS }, async (_, r) => {
    let i = r;
    while (!stop.done) {
      const path = paths[i++ % paths.length]!;
      await timed('public read', async () => {
        const res = await fetch(`${API}${path}`);
        await res.arrayBuffer();
        if (!res.ok) failures.push(`reader: GET ${path} → ${res.status}`);
      });
    }
  }));
}

async function main() {
  const at = (who: string) => `${who}-${RUN}@load.example`;
  const t0 = performance.now();

  // Users, created as an operator would (not part of the measured load).
  await createUser(at('se'), 'Section-Editor', SEED + 999, ['section_editor'], ['--section', 'agricultural-plant-sciences']);
  const ids = Array.from({ length: USERS }, (_, i) => i);
  await pool(ids, 8, async (i) => {
    await createUser(at(`a${i}`), `Author-${i}`, SEED + i, ['author']);
    await createUser(at(`r${i}`), `Reviewer-${i}`, SEED + 500 + i, ['reviewer'], ['--interests', `load ${RUN} ${i}`]);
  });
  console.log(`setup: ${USERS} authors, ${USERS} reviewers, 1 section editor (${((performance.now() - t0) / 1000).toFixed(0)} s)`);

  const anon = new Session('anon');
  const sections = await anon.call<{ id: number; slug: string; subtopics: string[] }[]>('setup', 'GET', '/sections');
  const area = sections.find((s) => s.slug === 'agricultural-plant-sciences')!;
  const manuscript = await docx('Results of a field trial with adequate replication across three sites and two seasons.');
  const checklist = Object.fromEntries(Object.keys(SUBMISSION_CHECKLIST).map((k) => [k, true]));

  // Phase A: every author submits at once.
  const stopA = { done: false };
  const readingA = readers(stopA);
  const submissions: string[] = new Array(USERS);
  const tA = performance.now();
  await Promise.all(ids.map(async (i) => {
    try {
      const s = await new Session(`author ${i}`).login(at(`a${i}`));
      const { id } = await s.call<{ id: string }>('create draft', 'POST', '/submissions', { section_id: area.id, subtopic: area.subtopics[i % area.subtopics.length], article_type: 'research_article' });
      await s.call('metadata', 'PUT', `/submissions/${id}/metadata`, {
        title: `Load test manuscript ${i} on drought tolerance in wheat`,
        abstract: 'A field study of drought tolerance across three sites and two seasons, with adequate replication.',
        keywords: ['wheat', 'drought', `load-${RUN}`],
        contributors: [{ given_name: 'Load', family_name: `Author-${i}`, email: at(`a${i}`), affiliation: `Institute ${SEED + i}`, country: 'PK', orcid: orcid(SEED + i), is_corresponding: true }],
      });
      await s.call('upload manuscript (scrubbed)', 'POST', `/submissions/${id}/files`, undefined, upload(manuscript, 'manuscript.docx', { kind: 'manuscript_anonymised' }));
      await s.call('upload title page', 'POST', `/submissions/${id}/files`, undefined, upload(PDF, 'title-page.pdf', { kind: 'title_page' }));
      await s.call('declarations', 'PUT', `/submissions/${id}/declarations`, {
        cover_letter: 'Please consider our manuscript.', conflict_statement: 'None declared.', funding_statement: 'None.',
        data_statement: 'Available on request.', ethics_approval: 'Not applicable.', biosafety_approval: 'Not applicable.', ai_disclosure: 'None.',
      });
      await s.call('submit', 'POST', `/submissions/${id}/submit`, { checklist });
      await s.call('author dashboard', 'GET', '/submissions');
      submissions[i] = id;
    } catch (e) {
      failures.push(String(e));
    }
  }));
  const phaseA = (performance.now() - tA) / 1000;
  stopA.done = true;
  await readingA;
  console.log(`phase A: ${USERS} concurrent submissions in ${phaseA.toFixed(1)} s`);

  // The editor screens each and invites its reviewer (one person's work).
  const mfa: { secret?: string } = {};
  const se = await new Session('section editor').login(at('se'), mfa);
  await pool(ids, 5, async (i) => {
    const id = submissions[i];
    if (!id) return;
    try {
      await se.call('screen', 'PUT', `/editorial/submissions/${id}/similarity`, { total: 8, max_source: 2 });
      await se.call('send to review', 'POST', `/editorial/submissions/${id}/send-to-review`, {});
      const found = await se.call<{ id: string; email: string }[]>('reviewer search', 'GET', `/editorial/submissions/${id}/reviewers?q=${encodeURIComponent(`load ${RUN} ${i}`)}`);
      const reviewer = found.find((c) => c.email === at(`r${i}`));
      if (!reviewer) throw new Error(`reviewer ${i} not found in search`);
      await se.call('invite', 'POST', `/editorial/submissions/${id}/assignments`, { reviewer_id: reviewer.id });
    } catch (e) {
      failures.push(String(e));
    }
  });

  // Phase B: every reviewer reviews at once.
  const stopB = { done: false };
  const readingB = readers(stopB);
  const tB = performance.now();
  await Promise.all(ids.map(async (i) => {
    if (!submissions[i]) return;
    try {
      const r = await new Session(`reviewer ${i}`).login(at(`r${i}`));
      const list = await r.call<{ id: string }[]>('reviewer dashboard', 'GET', '/reviewer/assignments');
      const assignment = list[0]!.id;
      await r.call('accept', 'POST', `/reviewer/assignments/${assignment}/respond`, { accept: true });
      const view = await r.call<{ files: { id: string }[] }>('open manuscript', 'GET', `/reviewer/assignments/${assignment}`);
      const { url } = await r.call<{ url: string }>('signed URL', 'GET', `/reviewer/assignments/${assignment}/files/${view.files[0]!.id}/url`);
      await timed('download from MinIO', async () => {
        const res = await fetch(url);
        await res.arrayBuffer();
        if (!res.ok) throw new Error(`download → ${res.status}`);
      });
      await r.call('submit report', 'POST', `/reviewer/assignments/${assignment}/report`, {
        originality: 4, design_soundness: 4, statistics: 3, conclusions: 4, clarity: 4, recommendation: 'minor_revision',
        author_comments: 'A careful study; please add replication details to the methods.', editor_comments: 'Sound.', conflict_declared: false,
      });
    } catch (e) {
      failures.push(String(e));
    }
  }));
  const phaseB = (performance.now() - tB) / 1000;
  stopB.done = true;
  await readingB;
  console.log(`phase B: ${USERS} concurrent reviews in ${phaseB.toFixed(1)} s`);

  const total = [...samples.values()].reduce((n, s) => n + s.length, 0);
  console.log(`\n${report()}\n`);
  console.log(`requests: ${total}; failures: ${failures.length}; submitted: ${submissions.filter(Boolean).length}/${USERS}`);
  for (const f of failures.slice(0, 10)) console.log(`  ${f}`);
  if (failures.length > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
