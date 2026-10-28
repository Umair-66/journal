import type { ApiEnv } from '@agriome/shared';

// The outside services a published article is deposited with, each behind an
// interface. Tests always use the mocks (mock-clients.ts); this build has no
// credentials, so the real Crossref client refuses until they are set, and no
// preservation provider is contracted yet (DELIVERY_PLAN Phase 4 entry gate).

export const CROSSREF_CLIENT = Symbol('CROSSREF_CLIENT');
export const PRESERVATION_CLIENT = Symbol('PRESERVATION_CLIENT');

export type CrossrefState = 'pending' | 'success' | 'failure';

export interface CrossrefClient {
  // POSTs one deposit file. Crossref answers at once; the outcome comes later
  // through the submission log, keyed by the doi_batch_id inside the file.
  submit(xml: string, batchId: string): Promise<void>;
  // Reads the submission log for a batch.
  status(batchId: string): Promise<{ state: CrossrefState; message: string }>;
}

export interface PreservationPackage {
  articleId: string;
  doi: string;
  title: string;
  pdfUrl: string;
  landingUrl: string;
}

export interface PreservationReceipt {
  receiptId: string;
  receivedAt: Date;
}

export interface PreservationClient {
  deposit(pkg: PreservationPackage): Promise<PreservationReceipt>;
}

export class NotConfiguredError extends Error {}

export const CROSSREF_SANDBOX_URL = 'https://test.crossref.org';
export const CROSSREF_PRODUCTION_URL = 'https://doi.crossref.org';

// Crossref's HTTPS deposit interface: POST /servlet/deposit (multipart, the
// file as "fname"), then GET /servlet/submissionDownload?type=result for the
// batch's diagnostic. The env schema refuses CROSSREF_SANDBOX=false outside
// production, so a development or staging build can only reach the sandbox.
export class HttpCrossrefClient implements CrossrefClient {
  readonly base: string;

  constructor(private readonly env: ApiEnv) {
    this.base = env.CROSSREF_SANDBOX ? CROSSREF_SANDBOX_URL : CROSSREF_PRODUCTION_URL;
  }

  private credentials(): { usr: string; pwd: string } {
    if (!this.env.CROSSREF_USERNAME || !this.env.CROSSREF_PASSWORD) {
      throw new NotConfiguredError('Crossref credentials are not configured (CROSSREF_USERNAME, CROSSREF_PASSWORD).');
    }
    return { usr: this.env.CROSSREF_USERNAME, pwd: this.env.CROSSREF_PASSWORD };
  }

  async submit(xml: string, batchId: string): Promise<void> {
    const { usr, pwd } = this.credentials();
    const form = new FormData();
    form.set('operation', 'doMDUpload');
    form.set('login_id', usr);
    form.set('login_passwd', pwd);
    form.set('fname', new Blob([xml], { type: 'application/xml' }), `${batchId}.xml`);
    const res = await fetch(`${this.base}/servlet/deposit`, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) });
    const body = await res.text();
    // Crossref answers an accepted upload with an HTML page saying SUCCESS.
    if (!res.ok || !/SUCCESS/i.test(body)) {
      throw new Error(`Crossref refused the deposit (${res.status}): ${body.slice(0, 300)}`);
    }
  }

  async status(batchId: string): Promise<{ state: CrossrefState; message: string }> {
    const { usr, pwd } = this.credentials();
    const url = new URL(`${this.base}/servlet/submissionDownload`);
    url.search = new URLSearchParams({ usr, pwd, doi_batch_id: batchId, type: 'result' }).toString();
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    return parseSubmissionLog(await res.text());
  }
}

// The result document: <doi_batch_diagnostic status="completed|queued|…">
// with one <record_diagnostic status="Success|Failure|Warning"> per DOI.
export function parseSubmissionLog(xml: string): { state: CrossrefState; message: string } {
  const batch = /<doi_batch_diagnostic[^>]*status="([^"]+)"/.exec(xml)?.[1];
  if (batch !== 'completed') return { state: 'pending', message: batch ? `Crossref: ${batch}` : 'Not yet in the submission log' };
  const records = [...xml.matchAll(/<record_diagnostic[^>]*status="([^"]+)"[\s\S]*?<msg>([\s\S]*?)<\/msg>/g)];
  const failed = records.find(([, s]) => s === 'Failure');
  if (failed || records.length === 0) return { state: 'failure', message: failed?.[2]?.trim() ?? 'No record in the submission log' };
  return { state: 'success', message: records.map(([, , m]) => m!.trim()).join('; ') };
}

export class NotConfiguredPreservationClient implements PreservationClient {
  deposit(): Promise<PreservationReceipt> {
    return Promise.reject(new NotConfiguredError('No preservation provider is contracted yet (Portico or CLOCKSS).'));
  }
}
