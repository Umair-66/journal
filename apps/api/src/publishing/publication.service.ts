import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { articleSlug, missingScholarTags, type ApiEnv, type ArticleKind, type ScholarInput } from '@jbi/shared';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';
import { SettingsService } from '../settings/settings.service';
import { JournalsService } from '../tenancy/tenancy';
import { inHouseCapGate, publishGate, type PublishFacts } from '../workflow/gates';
import { publicFileUrl } from '../storage/storage.service';

export interface ArticleRow {
  id: string;
  journal_id: string;
  submission_id: string | null;
  issue_id: number | null;
  slug: string;
  doi: string | null;
  first_page: number | null;
  last_page: number | null;
  published_at: Date | null;
  galley_key: string | null;
  licence: string;
  kind: ArticleKind;
  related_article_id: string | null;
  title: string | null;
  notice_text: string | null;
  retracted_at: Date | null;
  concern_at: Date | null;
  issue_position: number | null;
  suspended_at: Date | null;
  entered_manually: boolean;
  peer_review_note: string | null;
}

// Reference numbers and the in-house cap follow the journal's calendar year.
export const JOURNAL_TIMEZONE = 'Asia/Karachi';

const DECLARATION_COLUMNS = [
  'cover_letter',
  'conflict_statement',
  'funding_statement',
  'data_statement',
  'ethics_approval',
  'biosafety_approval',
  'ai_disclosure',
] as const;

// Making an article public. Every path to publication — online first, an
// issue going out, a notice — ends in markPublished, so the side effects are
// the same: the date is set once, the submission reaches its final stage, and
// the article becomes searchable.
@Injectable()
export class PublicationService {
  constructor(
    private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly journals: JournalsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async article(journalId: string, id: string, q: Queryable = this.db, lock = false): Promise<ArticleRow> {
    const row = await this.db.one<ArticleRow>(
      `SELECT * FROM articles WHERE id = $1 AND journal_id = $2${lock ? ' FOR UPDATE' : ''}`,
      [id, journalId],
      q,
    );
    if (!row) throw new NotFoundException('No such article');
    return row;
  }

  galleyUrl(key: string): string {
    return publicFileUrl(this.env.PUBLIC_FILES_URL, key);
  }

  // Google Scholar fetches citation_pdf_url anonymously and gives up on a
  // redirect or a login page: the galley must answer 200 with a PDF, directly.
  async galleyReachable(key: string): Promise<boolean> {
    try {
      const res = await fetch(this.galleyUrl(key), { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10_000) });
      await res.body?.cancel();
      return res.status === 200 && (res.headers.get('content-type') ?? '').startsWith('application/pdf');
    } catch {
      return false;
    }
  }

  async publishFacts(journalId: string, articleId: string, q: Queryable = this.db): Promise<PublishFacts> {
    const a = await this.article(journalId, articleId, q);
    const s = await this.db.one<Record<string, string | null> & { current_round: number; publication_blocked_at: Date | null }>(
      `SELECT * FROM submissions WHERE id = $1 AND journal_id = $2`,
      [a.submission_id, journalId],
      q,
    );
    if (!s) throw new NotFoundException('The article has no submission');
    const reports = await this.db.one<{ n: number }>(
      `SELECT count(*)::int AS n FROM review_assignments a JOIN submission_rounds r ON r.id = a.round_id
        WHERE a.submission_id = $1 AND a.journal_id = $3 AND r.round_number = $2 AND a.status = 'submitted'`,
      [a.submission_id, s.current_round, journalId],
      q,
    );
    const accept = await this.db.one(
      `SELECT 1 FROM editorial_decisions WHERE submission_id = $1 AND journal_id = $2 AND decision = 'accept'`,
      [a.submission_id, journalId],
      q,
    );
    return {
      enteredManually: a.entered_manually,
      peerReviewNote: a.peer_review_note,
      submittedReportsFinalRound: reports!.n,
      requiredReports: await this.settings.number(journalId, 'required_reports', 2, q),
      hasAcceptDecision: accept !== undefined,
      doi: a.doi,
      declarations: Object.fromEntries(DECLARATION_COLUMNS.map((c) => [c, s[c] ?? null])),
      galleyKey: a.galley_key,
      galleyReachable: a.galley_key ? await this.galleyReachable(a.galley_key) : null,
      // Suspending an article is the article-level form of the admin's
      // publication block (Phase 1R): the same check refuses both.
      publicationBlocked: s.publication_blocked_at !== null || a.suspended_at !== null,
      scholarMissing: missingScholarTags(await this.scholarInput(a, s, q)),
      ...(await this.depositFacts(journalId, a.id, q)),
    };
  }

  async depositFacts(journalId: string, articleId: string, q: Queryable = this.db) {
    const d = await this.db.one<{ crossref: boolean; preservation: boolean }>(
      `SELECT bool_or(target = 'crossref' AND status = 'succeeded') AS crossref,
              bool_or(target = 'preservation' AND receipt_id IS NOT NULL) AS preservation
         FROM deposits WHERE article_id = $1 AND journal_id = $2`,
      [articleId, journalId],
      q,
    );
    return {
      depositsRequired: !this.env.PUBLISH_GATE_SKIP_DEPOSITS,
      crossrefConfirmed: d?.crossref === true,
      preservationReceipt: d?.preservation === true,
    };
  }

  // What the article page's Google Scholar tags are built from, read from the
  // records rather than the page, so the gate holds before the page exists.
  async scholarInput(a: ArticleRow, s: Record<string, unknown>, q: Queryable = this.db): Promise<ScholarInput> {
    const { rows: authors } = await q.query<ScholarInput['authors'][number]>(
      'SELECT given_name, family_name FROM contributors WHERE submission_id = $1 AND journal_id = $2 ORDER BY sort_order',
      [a.submission_id, a.journal_id],
    );
    const issue = a.issue_id
      ? await this.db.one<{ volume: number; number: number }>(
          'SELECT volume, number FROM issues WHERE id = $1 AND journal_id = $2',
          [a.issue_id, a.journal_id],
          q,
        )
      : undefined;
    const settings = await this.settings.all(a.journal_id, q);
    const journal = await this.journals.byId(a.journal_id, q);
    return {
      journal_title: journal.name,
      title: a.title ?? (s.title as string | null) ?? null,
      authors,
      published_at: a.published_at ?? new Date(),
      volume: issue?.volume ?? null,
      issue: issue?.number ?? null,
      first_page: a.first_page,
      last_page: a.last_page,
      doi: a.doi,
      pdf_url: a.galley_key ? this.galleyUrl(a.galley_key) : null,
      abstract_html_url: a.doi ? this.journals.link(journal, `/articles/${articleSlug(a.doi)}`) : null,
      issn_online: (settings.issn_online as string | undefined) ?? null,
      issn_print: (settings.issn_print as string | undefined) ?? null,
      keywords: (s.keywords as string[] | null) ?? [],
    };
  }

  // The publish gate as one function of an article id (DELIVERY_PLAN 3).
  // Throws PublishGateError naming every failed check; changes nothing.
  async assertPublishable(journalId: string, articleId: string, q: Queryable = this.db): Promise<void> {
    publishGate(await this.publishFacts(journalId, articleId, q));
  }

  // The in-house cap as a function of the year: throws if accepting one more
  // in-house article would take the year over the cap.
  async assertInHouseCap(journalId: string, year: number, q: Queryable = this.db): Promise<void> {
    const counts = await this.db.one<{ accepted: number; in_house: number }>(
      `SELECT count(*)::int AS accepted, count(*) FILTER (WHERE is_in_house)::int AS in_house
         FROM submissions
        WHERE journal_id = $2 AND accepted_at IS NOT NULL
          AND extract(year FROM accepted_at AT TIME ZONE '${JOURNAL_TIMEZONE}') = $1`,
      [year, journalId],
      q,
    );
    inHouseCapGate({
      year,
      acceptedThisYear: counts!.accepted,
      inHouseThisYear: counts!.in_house,
      capPercent: await this.settings.number(journalId, 'in_house_cap_percent', 10, q),
    });
  }

  // The journal's plan (Phase 9) may cap the articles it publishes in a
  // calendar year. Notices and back-content entered by hand do not count.
  async assertPlanAllowsPublication(journalId: string, articleId: string, q: Queryable): Promise<void> {
    const row = await this.db.one<{ cap: number | null; published: number; already: boolean; counts: boolean }>(
      `SELECT p.max_articles_per_year AS cap,
              (SELECT count(*)::int FROM articles x
                WHERE x.journal_id = j.id AND x.kind = 'article' AND NOT x.entered_manually AND x.published_at IS NOT NULL
                  AND extract(year FROM x.published_at AT TIME ZONE '${JOURNAL_TIMEZONE}')
                    = extract(year FROM now() AT TIME ZONE '${JOURNAL_TIMEZONE}')) AS published,
              (SELECT a.published_at IS NOT NULL FROM articles a WHERE a.id = $2 AND a.journal_id = j.id) AS already,
              (SELECT a.kind = 'article' AND NOT a.entered_manually FROM articles a WHERE a.id = $2 AND a.journal_id = j.id) AS counts
         FROM journals j LEFT JOIN plans p ON p.code = j.plan
        WHERE j.id = $1`,
      [journalId, articleId],
      q,
    );
    if (!row || row.cap === null || row.already || !row.counts) return;
    if (row.published >= row.cap) {
      throw new ConflictException({
        code: 'plan_limit',
        message: `The journal's plan allows ${row.cap} articles a year, and ${row.published} have been published this year. Change the plan to publish more.`,
      });
    }
  }

  async journalYear(q: Queryable = this.db): Promise<number> {
    const row = await this.db.one<{ year: number }>(
      `SELECT extract(year FROM now() AT TIME ZONE '${JOURNAL_TIMEZONE}')::int AS year`,
      [],
      q,
    );
    return row!.year;
  }

  async markPublished(journalId: string, articleId: string, q: Queryable): Promise<void> {
    await this.assertPlanAllowsPublication(journalId, articleId, q);
    await q.query('UPDATE articles SET published_at = coalesce(published_at, now()) WHERE id = $1 AND journal_id = $2', [
      articleId,
      journalId,
    ]);
    await q.query(
      `UPDATE submissions SET stage = 'published', closed_at = coalesce(closed_at, now())
        WHERE journal_id = $2 AND id = (SELECT submission_id FROM articles WHERE id = $1 AND journal_id = $2)`,
      [articleId, journalId],
    );
    await q.query('SELECT refresh_article_search($1)', [articleId]);
  }
}
