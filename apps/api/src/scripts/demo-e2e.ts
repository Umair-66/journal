// End-to-end check of the demo path against the real stack (docker compose:
// Postgres, MinIO, Mailpit, Redis) and a running api. Run on a fresh
// database: registration → submission → screening → two reviews →
// acceptance → copyedit → proof → galley → DOI → online first → issue →
// retraction. Development only; refuses to run when NODE_ENV=production.
//
//   pnpm --filter @agriome/api demo:e2e
//
// Environment: API (default http://localhost:4000), MAILPIT_API (default
// http://localhost:8025/api/v1). Users are created with the user:create CLI.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { authenticator } from 'otplib';
import { loadRootEnvFile } from '../config';

loadRootEnvFile();
if (process.env.NODE_ENV === 'production') throw new Error('Not in production');

const API = process.env.API ?? 'http://localhost:4000';
const MAILPIT = process.env.MAILPIT_API ?? 'http://localhost:8025/api/v1';
const PASSWORD = 'demo passphrase for agriome';
const WHY = 'Demonstration run of the publishing workflow.';
const RUN = Date.now().toString(36);

let step = 0;
function log(message: string) {
  console.log(`${String(++step).padStart(2, '0')}. ${message}`);
}

class Session {
  private cookie = '';
  mfaSecret?: string;
  constructor(readonly name: string) {}

  async call<T = unknown>(method: string, path: string, body?: unknown, form?: FormData): Promise<T> {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0]!;
    const text = await res.text();
    if (!res.ok) throw new Error(`${this.name}: ${method} ${path} → ${res.status} ${text}`);
    return (text && res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as T;
  }

  get = <T = unknown>(path: string) => this.call<T>('GET', path);
  post = <T = unknown>(path: string, body: unknown = {}) => this.call<T>('POST', path, body);

  async login(email: string) {
    const me = await this.post<{ mfa_required: boolean; mfa_enabled: boolean }>('/auth/login', { email, password: PASSWORD });
    if (me.mfa_required) {
      if (!me.mfa_enabled) {
        const setup = await this.post<{ secret: string }>('/auth/mfa/setup');
        this.mfaSecret = setup.secret;
        await this.post('/auth/mfa/enable', { code: authenticator.generate(setup.secret) });
      } else {
        await this.post('/auth/mfa/verify', { code: authenticator.generate(this.mfaSecret!) });
      }
    }
    return this;
  }
}

function createUser(email: string, given: string, family: string, orcid: string, affiliation: string, roles: string[], extra: string[] = []) {
  // Node with the tsx loader, no shell: arguments with spaces stay whole.
  execFileSync(
    process.execPath,
    ['--import', 'tsx', resolve(__dirname, 'create-user.ts'), '--email', email, '--password', PASSWORD, '--given', given, '--family', family, '--orcid', orcid, '--affiliation', affiliation, ...roles.flatMap((r) => ['--role', r]), ...extra],
    { cwd: resolve(__dirname, '../..'), stdio: 'pipe' },
  );
}

// A valid ORCID iD with a correct check digit.
function orcid(seed: number): string {
  const body = `0000000${String(seed).padStart(8, '0')}`.slice(-15);
  let total = 0;
  for (const c of body) total = (total + Number(c)) * 2;
  const r = (12 - (total % 11)) % 11;
  return (body + (r === 10 ? 'X' : String(r))).match(/.{4}/g)!.join('-');
}

async function mailLink(to: string, subject: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const list = (await (await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${to} subject:"${subject}"`)}`)).json()) as { messages: { ID: string }[] };
    if (list.messages[0]) {
      const msg = (await (await fetch(`${MAILPIT}/message/${list.messages[0].ID}`)).json()) as { Text: string };
      return msg.Text.match(/https?:\/\/\S+/)![0];
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No mail "${subject}" to ${to} in Mailpit`);
}

async function docx(text: string): Promise<Blob> {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>');
  zip.file('docProps/core.xml', '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Sana Mirza</dc:creator></cp:coreProperties>');
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`);
  return new Blob([new Uint8Array(await zip.generateAsync({ type: 'nodebuffer' }))]);
}

const PDF = new Blob([new TextEncoder().encode('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')]);

function upload(file: Blob, name: string, fields: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', file, name);
  return form;
}

async function main() {
  const at = (who: string) => `${who}-${RUN}@demo.example`;
  // 1. Staff and reviewers, as an operator would create them.
  createUser(at('eic'), 'Demo', 'Editor-in-Chief', orcid(1001), 'Agriome', ['editor_in_chief', 'journal_manager']);
  createUser(at('se'), 'Demo', 'Section-Editor', orcid(1002), 'Agriome', ['section_editor'], ['--section', 'crop-genetics-genomics']);
  createUser(at('r1'), 'First', 'Reviewer', orcid(1003), 'Rothamsted Research', ['reviewer'], ['--country', 'GB', '--interests', 'wheat genetics,drought']);
  createUser(at('r2'), 'Second', 'Reviewer', orcid(1004), 'CIMMYT', ['reviewer'], ['--country', 'MX', '--interests', 'wheat genetics,GWAS']);
  createUser(at('ce'), 'Copy', 'Editor', orcid(1005), 'Agriome', ['copyeditor']);
  createUser(at('le'), 'Layout', 'Editor', orcid(1006), 'Agriome', ['layout_editor']);
  createUser(at('pr'), 'Proof', 'Reader', orcid(1007), 'Agriome', ['proofreader']);
  log('created the Editor-in-Chief/Journal Manager, a section editor, two reviewers and production staff');

  // 2. The author registers and confirms their email from Mailpit.
  const author = new Session('author');
  await author.post('/auth/register', {
    email: at('author'), password: PASSWORD, given_name: 'Sana', family_name: 'Mirza',
    affiliation: 'University of Agriculture, Faisalabad', country: 'PK', orcid: orcid(1008),
  });
  const verify = await mailLink(at('author'), 'Confirm your email address');
  await author.post('/auth/verify-email', { token: new URL(verify).searchParams.get('token') });
  log('author registered and confirmed the email address via Mailpit');

  // 3. Submission.
  const sections = await author.get<{ id: number; slug: string }[]>('/sections');
  const section = sections.find((s) => s.slug === 'crop-genetics-genomics')!.id;
  const { id } = await author.post<{ id: string }>('/submissions', { section_id: section, article_type: 'research_article' });
  await author.call('PUT', `/submissions/${id}/metadata`, {
    title: 'Heat tolerance loci in Pakistani wheat landraces',
    abstract: 'We mapped heat tolerance loci across 300 wheat landraces grown in three environments.',
    keywords: ['wheat', 'heat', 'GWAS'],
    contributors: [{ given_name: 'Sana', family_name: 'Mirza', email: at('author'), affiliation: 'University of Agriculture, Faisalabad', country: 'PK', orcid: orcid(1008), is_corresponding: true }],
  });
  await author.call('POST', `/submissions/${id}/files`, undefined, upload(await docx('Manuscript text.'), 'manuscript.docx', { kind: 'manuscript_anonymised' }));
  await author.call('POST', `/submissions/${id}/files`, undefined, upload(PDF, 'title-page.pdf', { kind: 'title_page' }));
  const statement = 'Not applicable.';
  await author.call('PUT', `/submissions/${id}/declarations`, {
    cover_letter: 'Please consider our manuscript.', conflict_statement: 'None declared.', funding_statement: 'Funded by Grant 1.',
    data_statement: 'NCBI PRJNA000001.', ethics_approval: statement, biosafety_approval: statement, ai_disclosure: 'None.',
  });
  const checklist = Object.fromEntries(['anonymised', 'title_page', 'line_numbers', 'self_citation', 'metadata_removed', 'all_authors_agree', 'not_elsewhere', 'sequence_data'].map((k) => [k, true]));
  const { reference } = await author.post<{ reference: string }>(`/submissions/${id}/submit`, { checklist });
  log(`submitted ${reference}; the manuscript was scrubbed and stored in MinIO`);

  // 4. Screening and two reviewers.
  const se = await new Session('section editor').login(at('se'));
  await se.call('PUT', `/editorial/submissions/${id}/similarity`, { total: 8, max_source: 2 });
  await se.post(`/editorial/submissions/${id}/send-to-review`);
  const candidates = await se.get<{ id: string; email: string }[]>(`/editorial/submissions/${id}/reviewers?q=wheat`);
  const reviewers = [at('r1'), at('r2')];
  for (const email of reviewers) {
    await se.post(`/editorial/submissions/${id}/assignments`, { reviewer_id: candidates.find((c) => c.email === email)!.id });
  }
  log('section editor enrolled in MFA, screened (similarity 8%/2%), sent to review and invited two reviewers');

  for (const email of reviewers) {
    const r = await new Session(email).login(email);
    const link = await mailLink(email, 'Invitation to review');
    const assignment = link.split('/reviews/')[1]!;
    await r.post(`/reviewer/assignments/${assignment}/respond`, { accept: true });
    await r.post(`/reviewer/assignments/${assignment}/report`, {
      originality: 4, design_soundness: 4, statistics: 3, conclusions: 4, clarity: 4, recommendation: 'accept',
      author_comments: 'A careful study; please add replication details to the methods.', editor_comments: 'Sound.', conflict_declared: false,
    });
  }
  log('both reviewers accepted from the emailed link and submitted reports');

  await se.post(`/editorial/submissions/${id}/decisions`, { decision: 'accept', letter_to_author: 'We are pleased to accept your manuscript for publication in Agriome.' });
  log('section editor accepted the manuscript');

  // 5. Production.
  await se.post(`/production/submissions/${id}/start`);
  const ce = await new Session('copyeditor').login(at('ce'));
  await ce.call('POST', `/production/submissions/${id}/copyedits`, undefined, upload(await docx('Copyedited text.'), 'copyedited.docx'));
  let view = await author.get<{ production: { id: string }[] }>(`/submissions/${id}`);
  await author.post(`/submissions/${id}/production/${view.production.at(-1)!.id}/respond`, { approve: true });
  await se.post(`/production/submissions/${id}/start-proofreading`);
  const le = await new Session('layout editor').login(at('le'));
  await le.call('POST', `/production/submissions/${id}/proofs`, undefined, upload(PDF, 'proof.pdf'));
  view = await author.get(`/submissions/${id}`);
  const proof = view.production.at(-1)!.id;
  await author.post(`/submissions/${id}/production/${proof}/respond`, { approve: true });
  const pr = await new Session('proofreader').login(at('pr'));
  await pr.post(`/production/submissions/${id}/rounds/${proof}/sign-off`);
  await le.post(`/production/submissions/${id}/galley`);
  const prod = await se.get<{ article: { id: string; galley_url: string } }>(`/production/submissions/${id}`);
  const galley = await fetch(prod.article.galley_url, { redirect: 'manual' });
  if (galley.status !== 200 || galley.headers.get('content-type') !== 'application/pdf') throw new Error(`galley not public: ${galley.status}`);
  log(`copyedit approved, proof signed off by author and proofreader; galley public at ${prod.article.galley_url} (anonymous GET: 200 application/pdf)`);

  // 6. Issue, DOI, online first, issue publication.
  const eic = await new Session('editor-in-chief').login(at('eic'));
  const volume = 1;
  const issue = await eic.post<{ id: string }>('/admin/issues', { volume, number: 1, year: 2027, scheduled_for: '2027-03-31', justification: WHY });
  await eic.call('PATCH', `/admin/issues/${issue.id}`, { status: 'in_preparation', justification: WHY });
  await eic.post(`/admin/issues/${issue.id}/articles`, { article_id: prod.article.id, justification: WHY });
  const withDoi = await se.get<{ article: { doi: string; slug: string }; publishable: { ok: boolean; failed: string[] } }>(`/production/submissions/${id}`);
  if (!withDoi.publishable.ok) throw new Error(`publish gate: ${withDoi.publishable.failed.join(', ')}`);
  log(`placed in Vol. 1, No. 1: DOI ${withDoi.article.doi}; publish gate passes, including the live galley check`);

  await se.post(`/production/articles/${prod.article.id}/publish`);
  let pub = await author.get<{ volume: number | null; doi: string }>(`/public/articles/${withDoi.article.slug}`);
  if (pub.volume !== null) throw new Error('expected online first');
  log('published online first (no volume/issue yet)');

  await eic.call('PUT', `/admin/issues/${issue.id}/order`, { articles: [{ article_id: prod.article.id, first_page: 1, last_page: 14 }], justification: WHY });
  try {
    await eic.post(`/admin/issues/${issue.id}/publish`, { justification: WHY });
    throw new Error('issue gate did not block');
  } catch (e) {
    if (!String(e).includes('422')) throw e;
  }
  await eic.post(`/admin/issues/${issue.id}/publish`, { justification: WHY, override: { justification: 'Demonstration issue with a single article.' } });
  pub = await author.get(`/public/articles/${withDoi.article.slug}`);
  if (pub.volume !== volume) throw new Error('expected volume after issue publication');
  log('issue gate refused one research article; published with an audited override — the article now shows Vol. 1, No. 1, pp. 1–14');

  // 7. Retraction.
  const notice = await eic.post<{ doi: string; slug: string }>(`/admin/articles/${prod.article.id}/notices`, {
    kind: 'retraction', notice_text: 'This article is retracted at the authors’ request: the seed lots were mislabelled.', justification: WHY,
  });
  const original = await author.get<{ retracted_at: string | null; notices: { slug: string }[] }>(`/public/articles/${withDoi.article.slug}`);
  if (!original.retracted_at || original.notices[0]?.slug !== notice.slug) throw new Error('retraction not linked');
  const oai = await (await fetch(`${API}/oai?verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:agriome.org:${withDoi.article.slug}`)).text();
  if (!oai.includes('status="deleted"')) throw new Error('OAI record not deleted');
  log(`retracted: notice ${notice.doi} published and linked; original still online with retracted_at set; OAI reports it deleted`);

  console.log(`\nDone. Article: /articles/${withDoi.article.slug}  Notice: /articles/${notice.slug}  Submission: ${reference}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
