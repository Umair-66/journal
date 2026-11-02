import { randomUUID } from 'node:crypto';
import { ConflictException, Inject, Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { articleSlug, doajApplies, publishingModel, type ApiEnv } from '@jbi/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthContext } from '../auth/auth-context';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { PublicationService } from '../publishing/publication.service';
import { SettingsService } from '../settings/settings.service';
import { JournalsService } from '../tenancy/tenancy';
import { CROSSREF_CLIENT, type CrossrefClient, NotConfiguredError, PRESERVATION_CLIENT, type PreservationClient } from './clients';
import { crossrefDepositXml, type CrossrefArticle } from './crossref-xml';
import { validateCrossrefXml } from './crossref-validate';
import { doajArticleJson, type DoajArticle } from './doaj';

export type DepositTarget = 'crossref' | 'doaj' | 'preservation';

export interface DepositRow {
  id: string;
  journal_id: string;
  article_id: string;
  target: DepositTarget;
  status: 'pending' | 'submitted' | 'succeeded' | 'failed';
  batch_id: string | null;
  receipt_id: string | null;
  attempts: number;
  next_attempt_at: Date;
  message: string | null;
  submitted_at: Date | null;
  confirmed_at: Date | null;
  doi_resolved_at: Date | null;
  alerted_at: Date | null;
}

// Tries before a deposit is marked failed and the editors are alerted; the
// wait doubles each time from five minutes (5, 10, 20, 40, 80 minutes).
export const MAX_ATTEMPTS = 6;
const backoffMs = (attempts: number) => Math.min(5 * 60_000 * 2 ** Math.max(attempts - 1, 0), 24 * 60 * 60_000);

// Deposits (DELIVERY_PLAN 4): Crossref registration, DOAJ metadata export and
// the preservation deposit, each recorded per article in `deposits`. The
// Crossref XML is validated against the vendored 5.3.1 schema before anything
// is sent. Clients are injected: the mocks in tests, and outside tests a
// Crossref client that only ever reaches the sandbox unless NODE_ENV is
// production (see env.ts), and a preservation client that refuses until a
// provider is contracted. Every method names the journal (Phase 9): its
// prefix, title and ISSNs go into the deposit, under one platform Crossref
// account that deposits for every journal's prefix (D-322).
@Injectable()
export class DepositsService {
  private readonly logger = new Logger(DepositsService.name);

  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
    private readonly publication: PublicationService,
    private readonly settings: SettingsService,
    private readonly journals: JournalsService,
    @Inject(CROSSREF_CLIENT) private readonly crossref: CrossrefClient,
    @Inject(PRESERVATION_CLIENT) private readonly preservation: PreservationClient,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  // ------------------------------------------------------------- reading

  async forArticle(journalId: string, articleId: string, q: Queryable = this.db): Promise<DepositRow[]> {
    const { rows } = await q.query<DepositRow>('SELECT * FROM deposits WHERE article_id = $1 AND journal_id = $2 ORDER BY target', [
      articleId,
      journalId,
    ]);
    return rows;
  }

  private async row(journalId: string, articleId: string, target: DepositTarget, q: Queryable): Promise<DepositRow> {
    await q.query('INSERT INTO deposits (journal_id, article_id, target) VALUES ($3, $1, $2) ON CONFLICT (article_id, target) DO NOTHING', [
      articleId,
      target,
      journalId,
    ]);
    return (await this.db.one<DepositRow>(
      'SELECT * FROM deposits WHERE article_id = $1 AND target = $2 AND journal_id = $3 FOR UPDATE',
      [articleId, target, journalId],
      q,
    ))!;
  }

  // The article as Crossref, DOAJ and the preservation service describe it.
  async metadata(
    journalId: string,
    articleId: string,
    q: Queryable = this.db,
  ): Promise<CrossrefArticle & { keywords: string[]; articleId: string; pdfUrl: string | null }> {
    const a = await this.publication.article(journalId, articleId, q);
    if (!a.doi) throw new ConflictException('The article has no DOI yet: place it in an issue first.');
    const s = a.submission_id
      ? await this.db.one<{ title: string; abstract: string | null; keywords: string[] | null }>(
          'SELECT title, abstract, keywords FROM submissions WHERE id = $1 AND journal_id = $2',
          [a.submission_id, journalId],
          q,
        )
      : undefined;
    const { rows: contributors } = await q.query<CrossrefArticle['contributors'][number]>(
      'SELECT given_name, family_name, affiliation, orcid FROM contributors WHERE submission_id = $1 AND journal_id = $2 ORDER BY sort_order',
      [a.submission_id, journalId],
    );
    const issue = a.issue_id
      ? await this.db.one<{ volume: number; number: number; doi: string | null }>(
          'SELECT volume, number, doi FROM issues WHERE id = $1 AND journal_id = $2',
          [a.issue_id, journalId],
          q,
        )
      : undefined;
    const journal = await this.journals.byId(journalId, q);
    return {
      articleId,
      doi: a.doi,
      resourceUrl: this.journals.link(journal, `/articles/${articleSlug(a.doi)}`),
      title: a.title ?? s?.title ?? '',
      abstract: a.notice_text ?? s?.abstract ?? null,
      contributors,
      publishedAt: a.published_at ?? new Date(),
      volume: issue?.volume ?? null,
      issue: issue?.number ?? null,
      issueDoi: issue?.doi ?? null,
      issueUrl: issue ? this.journals.link(journal, `/issues/${issue.volume}/${issue.number}`) : null,
      firstPage: a.first_page,
      lastPage: a.last_page,
      licence: a.licence,
      keywords: s?.keywords ?? [],
      pdfUrl: a.galley_key ? this.publication.galleyUrl(a.galley_key) : null,
    };
  }

  async crossrefXml(journalId: string, articleId: string, batchId?: string, q: Queryable = this.db): Promise<string> {
    const settings = await this.settings.all(journalId, q);
    const journal = await this.journals.byId(journalId, q);
    return crossrefDepositXml(
      {
        batchId: batchId ?? `${journal.slug}-${randomUUID()}`,
        timestamp: new Date(),
        depositorName: this.env.CROSSREF_DEPOSITOR_NAME,
        depositorEmail: this.env.CROSSREF_DEPOSITOR_EMAIL || this.env.MAIL_FROM,
        registrant: String(settings.publisher_name ?? '[Publisher name]'), // preflight-allow: fallback if the setting is missing; the database check covers the setting
        journalTitle: journal.name,
        issnOnline: (settings.issn_online as string | undefined) ?? null,
        issnPrint: (settings.issn_print as string | undefined) ?? null,
      },
      await this.metadata(journalId, articleId, q),
    );
  }

  // ------------------------------------------------------------ Crossref

  // Builds, validates and sends a deposit. A schema failure is refused (422)
  // and nothing is sent; a send failure is retried by the deposit job.
  async depositCrossref(journalId: string, auth: AuthContext | null, articleId: string): Promise<DepositRow> {
    const batchId = `${(await this.journals.byId(journalId)).slug}-${randomUUID()}`;
    const xml = await this.crossrefXml(journalId, articleId, batchId);
    const errors = await validateCrossrefXml(xml);
    if (errors.length > 0) {
      throw new UnprocessableEntityException({ message: 'The Crossref deposit does not validate against schema 5.3.1; nothing was sent.', code: 'crossref_schema', errors });
    }
    let sent: string | null = null;
    try {
      await this.crossref.submit(xml, batchId);
    } catch (error) {
      if (error instanceof NotConfiguredError) throw new ConflictException(error.message);
      sent = error instanceof Error ? error.message : String(error);
    }
    return this.db.tx(async (q) => {
      const row = await this.row(journalId, articleId, 'crossref', q);
      const attempts = row.attempts + 1;
      const failed = sent !== null && attempts >= MAX_ATTEMPTS;
      await q.query(
        `UPDATE deposits SET status = $3::deposit_status, batch_id = CASE WHEN $4::text IS NULL THEN $2 ELSE batch_id END,
                attempts = $5, next_attempt_at = $6, message = $4, submitted_at = CASE WHEN $4::text IS NULL THEN now() ELSE submitted_at END,
                confirmed_at = NULL, doi_resolved_at = NULL, updated_at = now()
          WHERE id = $1 AND journal_id = $7`,
        [row.id, batchId, sent === null ? 'submitted' : failed ? 'failed' : 'pending', sent, attempts, new Date(Date.now() + backoffMs(attempts)), journalId],
      );
      await this.record(journalId, auth, articleId, sent === null ? 'deposit.crossref_submitted' : 'deposit.crossref_send_failed', { batch_id: batchId, attempt: attempts, error: sent ?? undefined }, q);
      if (failed) await this.alert(journalId, articleId, 'Crossref deposit failed', sent!, q);
      return (await this.db.one<DepositRow>('SELECT * FROM deposits WHERE id = $1 AND journal_id = $2', [row.id, journalId], q))!;
    });
  }

  // Reads the submission log for the latest batch. On success, checks the
  // DOI resolves: doi.org must answer 302 to the article page.
  async checkCrossref(journalId: string, auth: AuthContext | null, articleId: string): Promise<DepositRow> {
    const current = await this.db.one<DepositRow>(
      `SELECT * FROM deposits WHERE article_id = $1 AND journal_id = $2 AND target = 'crossref'`,
      [articleId, journalId],
    );
    if (!current?.batch_id || current.status !== 'submitted') throw new ConflictException('There is no Crossref deposit awaiting its result.');
    const result = await this.crossref.status(current.batch_id);
    const meta = result.state === 'success' ? await this.metadata(journalId, articleId) : null;
    const resolves = meta ? await this.doiResolves(meta.doi, meta.resourceUrl) : false;
    return this.db.tx(async (q) => {
      const row = await this.row(journalId, articleId, 'crossref', q);
      if (result.state === 'pending') {
        await q.query('UPDATE deposits SET next_attempt_at = $2, message = $3, updated_at = now() WHERE id = $1 AND journal_id = $4', [
          row.id,
          new Date(Date.now() + backoffMs(1)),
          result.message,
          journalId,
        ]);
      } else {
        await q.query(
          `UPDATE deposits SET status = $2::deposit_status, message = $3, confirmed_at = CASE WHEN $2::deposit_status = 'succeeded' THEN now() END,
                  doi_resolved_at = CASE WHEN $4::boolean THEN now() END, next_attempt_at = $5, updated_at = now()
            WHERE id = $1 AND journal_id = $6`,
          // A DOI that does not resolve yet is checked again by the job.
          [row.id, result.state === 'success' ? 'succeeded' : 'failed', result.message, resolves, new Date(Date.now() + backoffMs(1)), journalId],
        );
        await this.record(journalId, auth, articleId, result.state === 'success' ? 'deposit.crossref_confirmed' : 'deposit.crossref_failed', { batch_id: row.batch_id, message: result.message, doi_resolves: resolves }, q);
        if (result.state === 'failure') await this.alert(journalId, articleId, 'Crossref rejected a deposit', result.message, q);
      }
      return (await this.db.one<DepositRow>('SELECT * FROM deposits WHERE id = $1 AND journal_id = $2', [row.id, journalId], q))!;
    });
  }

  // doi.org answers a registered DOI with a redirect to its resource URL.
  async doiResolves(doi: string, resourceUrl: string): Promise<boolean> {
    try {
      const res = await fetch(`https://doi.org/${doi}`, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
      await res.body?.cancel();
      return res.status === 302 && res.headers.get('location') === resourceUrl;
    } catch {
      return false;
    }
  }

  // ------------------------------------------------------- preservation

  async preserve(journalId: string, auth: AuthContext | null, articleId: string): Promise<DepositRow> {
    const meta = await this.metadata(journalId, articleId);
    if (!meta.pdfUrl) throw new ConflictException('There is no galley to preserve.');
    let receipt: Awaited<ReturnType<PreservationClient['deposit']>> | null = null;
    let error: string | null = null;
    try {
      receipt = await this.preservation.deposit({ articleId, doi: meta.doi, title: meta.title, pdfUrl: meta.pdfUrl, landingUrl: meta.resourceUrl });
    } catch (e) {
      if (e instanceof NotConfiguredError) throw new ConflictException(e.message);
      error = e instanceof Error ? e.message : String(e);
    }
    return this.db.tx(async (q) => {
      const row = await this.row(journalId, articleId, 'preservation', q);
      const attempts = row.attempts + 1;
      const failed = error !== null && attempts >= MAX_ATTEMPTS;
      await q.query(
        `UPDATE deposits SET status = $2::deposit_status, receipt_id = coalesce($3, receipt_id), attempts = $4, message = $5,
                submitted_at = coalesce(submitted_at, now()), confirmed_at = $6, next_attempt_at = $7, updated_at = now()
          WHERE id = $1 AND journal_id = $8`,
        [row.id, receipt ? 'succeeded' : failed ? 'failed' : 'pending', receipt?.receiptId ?? null, attempts, error, receipt?.receivedAt ?? null, new Date(Date.now() + backoffMs(attempts)), journalId],
      );
      await this.record(journalId, auth, articleId, receipt ? 'deposit.preservation_receipt' : 'deposit.preservation_failed', { receipt_id: receipt?.receiptId, attempt: attempts, error: error ?? undefined }, q);
      if (failed) await this.alert(journalId, articleId, 'Preservation deposit failed', error!, q);
      return (await this.db.one<DepositRow>('SELECT * FROM deposits WHERE id = $1 AND journal_id = $2', [row.id, journalId], q))!;
    });
  }

  // ---------------------------------------------------------------- DOAJ

  // DOAJ metadata for every published article (or the ones named), for
  // upload by hand once the journal is in DOAJ. Records the export per article.
  async doajExport(auth: AuthContext, articleIds?: string[]): Promise<DoajArticle[]> {
    const settings = await this.settings.all(auth.journalId);
    if (!doajApplies(publishingModel(settings.publishing_model))) {
      throw new ConflictException({ code: 'doaj_not_open_access', message: 'DOAJ lists fully open-access journals only; the publishing model is subscription or hybrid' });
    }
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT id FROM articles WHERE journal_id = $2 AND published_at IS NOT NULL AND published_at <= now() AND doi IS NOT NULL
         AND ($1::uuid[] IS NULL OR id = ANY($1)) ORDER BY published_at`,
      [articleIds ?? null, auth.journalId],
    );
    const journal = { issnOnline: (settings.issn_online as string) ?? null, issnPrint: (settings.issn_print as string) ?? null };
    const out: DoajArticle[] = [];
    for (const { id } of rows) out.push(doajArticleJson(await this.metadata(auth.journalId, id), journal));
    await this.db.tx(async (q) => {
      for (const { id } of rows) {
        const row = await this.row(auth.journalId, id, 'doaj', q);
        await q.query(
          `UPDATE deposits SET status = 'submitted', submitted_at = now(), message = 'Exported to file; upload awaits DOAJ acceptance', updated_at = now()
            WHERE id = $1 AND journal_id = $2`,
          [row.id, auth.journalId],
        );
      }
      await this.audit.record(
        { journalId: auth.journalId, actorId: auth.user.id, actorRole: 'journal_manager', action: 'deposit.doaj_exported', subjectType: 'journal', subjectId: 'doaj', payload: { articles: rows.length }, meta: auth.meta },
        q,
      );
    });
    return out;
  }

  // ----------------------------------------------------------------- job

  // The deposit job: sends due Crossref deposits, reads due submission logs
  // and re-checks DOIs that did not resolve yet, and retries preservation.
  // `only` limits the sweep to some articles (tests).
  async runAllDue(now: Date = new Date()): Promise<number> {
    let n = 0;
    for (const journalId of await this.journals.openJournalIds()) n += await this.runDue(journalId, now);
    return n;
  }

  async runDue(journalId: string, now: Date = new Date(), only?: string[]): Promise<number> {
    const { rows } = await this.db.query<DepositRow>(
      `SELECT * FROM deposits
        WHERE journal_id = $3 AND next_attempt_at <= $1
          AND (status IN ('pending', 'submitted') OR (target = 'crossref' AND status = 'succeeded' AND doi_resolved_at IS NULL))
          AND target <> 'doaj'
          AND ($2::uuid[] IS NULL OR article_id = ANY($2))
        ORDER BY next_attempt_at LIMIT 100`,
      [now, only ?? null, journalId],
    );
    for (const d of rows) {
      try {
        if (d.target === 'crossref' && d.status === 'pending') await this.depositCrossref(journalId, null, d.article_id);
        else if (d.target === 'crossref' && d.status === 'submitted') await this.checkCrossref(journalId, null, d.article_id);
        else if (d.target === 'crossref') await this.recheckResolution(d);
        else if (d.target === 'preservation') await this.preserve(journalId, null, d.article_id);
      } catch (error) {
        this.logger.warn(`deposit ${d.target} for ${d.article_id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return rows.length;
  }

  private async recheckResolution(d: DepositRow): Promise<void> {
    const meta = await this.metadata(d.journal_id, d.article_id);
    const resolves = await this.doiResolves(meta.doi, meta.resourceUrl);
    await this.db.query(
      'UPDATE deposits SET doi_resolved_at = CASE WHEN $2::boolean THEN now() END, next_attempt_at = $3, updated_at = now() WHERE id = $1 AND journal_id = $4',
      [d.id, resolves, new Date(Date.now() + backoffMs(4)), d.journal_id],
    );
  }

  // Queues a fresh Crossref deposit, e.g. when an issue publishes and the
  // article gains its pages. Only for articles already registered or queued.
  async requeueCrossref(journalId: string, articleId: string, q: Queryable): Promise<void> {
    await q.query(
      `UPDATE deposits SET status = 'pending', attempts = 0, next_attempt_at = now(), message = 'Re-deposit queued', updated_at = now()
        WHERE article_id = $1 AND journal_id = $2 AND target = 'crossref' AND status IN ('submitted', 'succeeded', 'failed')`,
      [articleId, journalId],
    );
  }

  // ------------------------------------------------------------- helpers

  private async record(
    journalId: string,
    auth: AuthContext | null,
    articleId: string,
    action: string,
    payload: Record<string, unknown>,
    q: Queryable,
  ) {
    await this.audit.record(
      { journalId, actorId: auth?.user.id ?? null, actorRole: null, action, subjectType: 'article', subjectId: articleId, payload, meta: auth?.meta },
      q,
    );
  }

  private async alert(journalId: string, articleId: string, event: string, detail: string, q: Queryable): Promise<void> {
    await q.query(`UPDATE deposits SET alerted_at = now() WHERE article_id = $1 AND journal_id = $2 AND status = 'failed'`, [articleId, journalId]);
    const a = await this.db.one<{ doi: string | null }>('SELECT doi FROM articles WHERE id = $1 AND journal_id = $2', [articleId, journalId], q);
    if (!a) throw new NotFoundException('No such article');
    const { rows } = await q.query<{ email: string }>(
      `SELECT DISTINCT u.email FROM users u JOIN user_roles r ON r.user_id = u.id
        WHERE u.is_active AND r.journal_id = $1 AND r.role IN ('editor_in_chief', 'journal_manager')`,
      [journalId],
    );
    const link = await this.notify.link(journalId, '/admin/compliance');
    for (const r of rows) {
      await this.notify.email(journalId, r.email, 'compliance_alert', { event, detail: `${a.doi ?? articleId}: ${detail}`, link });
    }
  }
}
