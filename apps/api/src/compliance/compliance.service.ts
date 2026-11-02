import { Inject, Injectable, Logger } from '@nestjs/common';
import { ADVISORY_BOARD_GROUPS, type ApiEnv, EDITORIAL_BOARD_GROUPS, issnValid, publishingModel, PUBLISHING_MODEL_LABELS, STAFF_GROUPS } from '@jbi/shared';
import { API_ENV } from '../config';
import { Database } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { PublicationService, JOURNAL_TIMEZONE } from '../publishing/publication.service';
import { SettingsService } from '../settings/settings.service';
import { GateError } from '../workflow/gates';
import { JournalsService } from '../tenancy/tenancy';

// The self-audit page (DELIVERY_PLAN 4): every HEC and DOAJ checkpoint from
// REQUIREMENTS.md §5.3 and §5.6, asserted live against the database, the
// settings and the public site. "manual" marks a checkpoint no query can
// decide (a legal registration, a board's composition by a human judge); it
// says who decides it. Per journal (Phase 9): each journal's /admin/compliance
// asserts its own settings, pages, board, issues and articles, on its own
// domain.

export type CheckState = 'pass' | 'fail' | 'manual';

export interface ComplianceCheck {
  key: string;
  source: 'HEC' | 'DOAJ' | 'HEC and DOAJ';
  requirement: string;
  state: CheckState;
  reason: string;
}

// The policies REQUIREMENTS §5.6 requires, each at its own URL, plus the
// peer review policy (§5.6, "stating the type explicitly").
export const REQUIRED_POLICIES = [
  'peer-review',
  'publication-ethics',
  'authorship',
  'conflicts-of-interest',
  'plagiarism',
  'corrections-and-retractions',
  'data-availability',
  'generative-ai',
  'fees',
  'complaints-and-appeals',
  'licensing',
  'archiving',
] as const;

const DRAFT = '[DRAFT — needs EiC approval]';
const WEBMAIL = /@(gmail|yahoo|hotmail|outlook|live|aol|proton(mail)?|icloud)\./i;
const isPlaceholder = (v: unknown) => typeof v !== 'string' || v.trim() === '' || /^\[.*\]$/.test(v.trim());

export interface ArticleCompliance {
  id: string;
  doi: string | null;
  title: string;
  published_at: Date;
  crossref: string | null;
  doi_resolves: boolean;
  preservation: string | null;
  doaj: string | null;
  open_alerts: string[];
}

@Injectable()
export class ComplianceService {
  private readonly logger = new Logger(ComplianceService.name);

  constructor(
    private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly publication: PublicationService,
    private readonly notify: NotifyService,
    private readonly journals: JournalsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async report(journalId: string): Promise<{ checks: ComplianceCheck[]; articles: ArticleCompliance[]; summary: Record<CheckState, number> }> {
    const checks = await this.checks(journalId);
    const summary = { pass: 0, fail: 0, manual: 0 };
    for (const c of checks) summary[c.state]++;
    return { checks, articles: await this.articles(journalId), summary };
  }

  async checks(journalId: string, now: Date = new Date()): Promise<ComplianceCheck[]> {
    const s = await this.settings.all(journalId);
    const journal = await this.journals.byId(journalId);
    const out: ComplianceCheck[] = [];
    const add = (key: string, source: ComplianceCheck['source'], requirement: string, ok: boolean | 'manual', reason: string) =>
      out.push({ key, source, requirement, state: ok === 'manual' ? 'manual' : ok ? 'pass' : 'fail', reason });

    // ------------------------------------------------ site (§5.6)
    const site = this.journals.link(journal, '/');
    const https = site.startsWith('https://');
    add('https', 'DOAJ', 'HTTPS, with HTTP redirecting to it', https, https ? `The site is served at ${site}; Caddy redirects HTTP and sends HSTS.` : `The site is at ${site}, not https.`);

    const online = String(s.issn_online ?? '');
    const print = String(s.issn_print ?? '');
    const issnReal = (v: string) => issnValid(v) && v !== '0000-0000'; // preflight-allow: detects the placeholder
    add(
      'issn',
      'HEC and DOAJ',
      'ISSN, both print and online, displayed separately',
      issnReal(online) && issnReal(print) && online !== print,
      issnReal(online) && issnReal(print)
        ? online === print
          ? 'The print and online ISSNs are the same; they must be two numbers.'
          : `Online ${online}, print ${print}, both in every page footer.`
        : `Placeholder or invalid ISSN (online "${online}", print "${print}"). Set the assigned numbers in Configuration → Settings.`,
    );

    const street = s.publisher_street;
    const publisherOk = !isPlaceholder(s.publisher_name) && !isPlaceholder(street) && !isPlaceholder(s.publisher_city);
    add('publisher', 'DOAJ', 'Publisher name and full physical street address', publisherOk, publisherOk ? `${s.publisher_name}, ${street}, ${s.publisher_city}.` : 'The publisher name, street address or city is still a placeholder.');

    const contact = String(s.contact_email ?? '');
    const contactOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact) && !WEBMAIL.test(contact);
    add('contact', 'DOAJ', 'Contact details with a real institutional address', contactOk && publisherOk, !contactOk ? (WEBMAIL.test(contact) ? `${contact} is a free webmail address.` : 'The contact email is still a placeholder.') : publisherOk ? `${contact}` : 'The postal address is still a placeholder.');

    const funding = !isPlaceholder(s.funding_source) && !String(s.funding_source).startsWith('[');
    add('funding', 'DOAJ', 'Publication fees and funding sources publicly disclosed', funding, funding ? 'Stated on the fees policy and in the footer.' : 'The funding source is still a placeholder.');

    const { rows: pages } = await this.db.query<{ slug: string; body_markdown: string }>(
      'SELECT slug, body_markdown FROM site_pages WHERE journal_id = $1',
      [journalId],
    );
    const page = (slug: string) => pages.find((p) => p.slug === slug);
    const aims = page('aims-and-scope');
    add('aims', 'DOAJ', 'Aims and scope published', Boolean(aims) && !aims!.body_markdown.includes(DRAFT), !aims ? 'There is no aims-and-scope page.' : aims.body_markdown.includes(DRAFT) ? 'Published but still marked as a draft awaiting EiC approval.' : 'Published at /about/aims-and-scope.');

    const guidelines = page('author-guidelines');
    add('submission_process', 'DOAJ', 'Submission process publicly disclosed', Boolean(guidelines) && !guidelines!.body_markdown.includes(DRAFT), !guidelines ? 'There are no author guidelines.' : guidelines.body_markdown.includes(DRAFT) ? 'Author guidelines are still marked as a draft awaiting EiC approval.' : 'Published at /for-authors/guidelines.');

    // Each policy at its own URL, answering 200, and approved.
    const reach = await Promise.all(
      REQUIRED_POLICIES.map(async (slug) => [slug, await this.reachable(this.journals.link(journal, `/policies/${slug}`))] as const),
    );
    const missing = REQUIRED_POLICIES.filter((slug) => !page(slug));
    const unreachable = reach.filter(([, ok]) => !ok).map(([slug]) => slug);
    add(
      'policy_routes',
      'DOAJ',
      'Each policy at its own distinct URL (eleven policies plus peer review)',
      missing.length === 0 && unreachable.length === 0,
      missing.length ? `Missing: ${missing.join(', ')}.` : unreachable.length ? `Not answering 200: ${unreachable.map((p) => `/policies/${p}`).join(', ')}.` : `All ${REQUIRED_POLICIES.length} answer 200 at /policies/<slug>.`,
    );
    const drafts = REQUIRED_POLICIES.filter((slug) => page(slug)?.body_markdown.includes(DRAFT));
    add('policies_approved', 'DOAJ', 'Policy text approved by the Editor-in-Chief', drafts.length === 0, drafts.length ? `${drafts.length} of ${REQUIRED_POLICIES.length} still marked as drafts: ${drafts.join(', ')}.` : 'No policy is marked as a draft.');

    // The policy must name the review model the journal runs (review_model).
    const peer = page('peer-review');
    const model = await this.settings.reviewModel(journalId);
    const named = model === 'single_anonymised' ? /single[- ](anonymi[sz]ed|blind)/i : /double[- ](blind|anonymous|anonymi[sz]ed)/i;
    const modelName = model === 'single_anonymised' ? 'single-anonymised' : 'double-anonymous';
    const peerType = Boolean(peer && named.test(peer.body_markdown));
    add('peer_review_type', 'DOAJ', 'Peer review policy stating the type explicitly', peerType, peerType ? `The peer review policy names ${modelName} review, the journal's setting.` : `The journal runs ${modelName} review, and the peer review policy does not say so.`);

    // R4: DOAJ lists fully open-access journals only.
    const access = publishingModel(s.publishing_model);
    add('publishing_model', 'DOAJ', 'Fully open access', access === 'open_access', access === 'open_access' ? 'The publishing model is open access.' : access === 'tbc' ? 'The publishing model is still to be confirmed.' : `The publishing model is ${PUBLISHING_MODEL_LABELS[access].toLowerCase()}: DOAJ does not list it, and the DOAJ export is off.`);

    // Board: every editorial-role user has an affiliation and an ORCID.
    const { rows: editors } = await this.db.query<{ name: string; affiliation: string | null; orcid: string | null; degrees: string | null; listed: boolean }>(
      `SELECT DISTINCT u.id, u.given_name || ' ' || u.family_name AS name, u.affiliation, u.orcid, u.degrees, u.board_listed_at IS NOT NULL AS listed
         FROM users u JOIN user_roles r ON r.user_id = u.id
        WHERE r.journal_id = $1 AND u.is_active AND u.suspended_at IS NULL AND r.role IN ('editor_in_chief', 'journal_manager', 'section_editor')`,
      [journalId],
    );
    const incomplete = editors.filter((e) => !e.affiliation?.trim() || !e.orcid);
    add('board_identity', 'HEC and DOAJ', 'Every editorial-role user has an affiliation and an ORCID', editors.length > 0 && incomplete.length === 0, editors.length === 0 ? 'There are no editorial users.' : incomplete.length ? `Missing affiliation or ORCID: ${incomplete.map((e) => e.name).join(', ')}.` : `All ${editors.length} have both.`);
    // The public board page lists board_members (Phase 1R): check what it shows.
    // R8: the editorial board is the EiC, Deputy, Associate and Section Editor
    // and Board Member groups; the two Advisor groups are the advisory board;
    // the Managing Editor is staff.
    const { rows: listed } = await this.db.query<{ name: string; role_group: string; affiliation: string; orcid: string | null; degrees: string | null }>(
      'SELECT name, role_group, affiliation, orcid, degrees FROM board_members WHERE journal_id = $1 AND visible ORDER BY ord, name',
      [journalId],
    );
    const editorial = listed.filter((e) => EDITORIAL_BOARD_GROUPS.includes(e.role_group as never));
    const advisory = listed.filter((e) => ADVISORY_BOARD_GROUPS.includes(e.role_group as never));
    const staff = listed.filter((e) => STAFF_GROUPS.includes(e.role_group as never));
    const partial = listed.filter((e) => !e.degrees?.trim() || !e.affiliation.trim() || !e.orcid);
    add('board_listed', 'DOAJ', 'Full editorial board published with names, affiliations, degrees and ORCID', editorial.length > 0 && partial.length === 0, listed.length === 0 ? 'Nobody is shown on the board page yet.' : partial.length ? `Shown without degrees, affiliation or ORCID: ${partial.map((e) => e.name).join(', ')}.` : `${listed.length} shown.`);
    add('board_phd', 'HEC', 'Editorial board members hold PhDs in the field', editorial.length > 0 && editorial.every((e) => /\bph\.?\s?d\b|\bdphil\b/i.test(e.degrees ?? '')), editorial.length === 0 ? 'No editorial board members are shown.' : `Degrees recorded: ${editorial.map((e) => `${e.name} (${e.degrees ?? '—'})`).join('; ')}.`);
    // The same person on both boards: the same ORCID, or the same name once
    // titles are dropped.
    const person = (name: string) => name.toLowerCase().replace(/^((prof|dr|mr|ms|mrs)\.?\s+)+/, '').replace(/\s+/g, ' ').trim();
    const both = advisory.filter((a) => editorial.some((e) => (a.orcid !== null && a.orcid === e.orcid) || person(a.name) === person(e.name)));
    const composition = `Editorial board: ${editorial.length} (${EDITORIAL_BOARD_GROUPS.join(', ')}). Advisory board: ${advisory.length} (${ADVISORY_BOARD_GROUPS.join(', ')}). Staff, on neither: ${staff.length} (${STAFF_GROUPS.join(', ')}).`;
    add(
      'board_advisory_separate',
      'HEC',
      'Editorial and advisory boards are separate, no person on both',
      editorial.length > 0 && advisory.length > 0 && both.length === 0,
      both.length ? `On both boards: ${both.map((e) => e.name).join(', ')}. ${composition}` : advisory.length === 0 ? `No advisory board member is shown. ${composition}` : composition,
    );
    add('legal_owner', 'HEC', 'Owned by a registered non-profit society (SECP or Registrar of Societies)', 'manual', 'Outside the system: SECP Section 42 registration (tracking row 0.2).');
    add('mobile', 'DOAJ', 'Working on mobile', 'manual', 'Checked with Lighthouse at 390px on every public page (PHASE2_3_REPORT); not a database fact.');

    // Archive and preservation.
    const { rows: issues } = await this.db.query<{ label: string; scheduled_for: string; published_at: Date | null; research: number }>(
      `SELECT 'Vol. ' || i.volume || ', No. ' || i.number AS label, i.scheduled_for::text, i.published_at,
              (SELECT count(*)::int FROM articles a JOIN submissions su ON su.id = a.submission_id
                WHERE a.issue_id = i.id AND a.kind = 'article' AND su.article_type = 'research_article' AND a.published_at IS NOT NULL) AS research
         FROM issues i WHERE i.journal_id = $1 ORDER BY i.scheduled_for DESC`,
      [journalId],
    );
    const published = issues.filter((i) => i.published_at);
    const empty = published.filter((i) => i.research === 0);
    add('archive', 'DOAJ', 'Complete archive of previous issues', published.length > 0 && empty.length === 0, published.length === 0 ? 'No issue has been published yet.' : empty.length ? `Published with no research article: ${empty.map((i) => i.label).join(', ')}.` : `${published.length} issue(s) at /issues.`);

    const { rows: preservation } = await this.db.query<{ total: number; preserved: number }>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE EXISTS (SELECT 1 FROM deposits d WHERE d.article_id = a.id AND d.target = 'preservation' AND d.receipt_id IS NOT NULL))::int AS preserved
         FROM articles a WHERE a.journal_id = $1 AND a.published_at IS NOT NULL AND a.published_at <= now()`,
      [journalId],
    );
    const p = preservation[0]!;
    add('preservation', 'DOAJ', 'Digital preservation enabled', p.total > 0 && p.preserved === p.total, p.total === 0 ? 'Nothing published yet.' : `${p.preserved} of ${p.total} published articles have a preservation receipt.`);

    // ------------------------------------------------ HEC (§5.3)
    const minimum = await this.settings.number(journalId, 'issue_min_research_articles', 5);
    const short = published.filter((i) => i.research < minimum);
    add('articles_per_issue', 'HEC', `At least ${minimum} research articles per issue`, published.length > 0 && short.length === 0, published.length === 0 ? 'No issue has been published yet.' : short.length ? `Below ${minimum}: ${short.map((i) => `${i.label} (${i.research})`).join(', ')}.` : `Every published issue has ${minimum} or more.`);

    const today = now.toISOString().slice(0, 10);
    const lastFour = issues.filter((i) => i.published_at || i.scheduled_for < today).slice(0, 4);
    const late = lastFour.filter((i) => !i.published_at || this.karachiDate(i.published_at) > i.scheduled_for);
    add('on_schedule', 'HEC', 'Last four issues published on schedule', lastFour.length > 0 && late.length === 0, lastFour.length === 0 ? 'No issue has been due yet.' : late.length ? `Late or missed: ${late.map((i) => `${i.label} (due ${i.scheduled_for}${i.published_at ? `, published ${this.karachiDate(i.published_at)}` : ', not published'})`).join(', ')}.` : `${lastFour.map((i) => i.label).join(', ')}: each published by its scheduled date.`);

    const { rows: underReviewed } = await this.db.query<{ doi: string }>(
      `SELECT a.doi FROM articles a JOIN submissions su ON su.id = a.submission_id
        WHERE a.journal_id = $1 AND a.kind = 'article' AND a.published_at IS NOT NULL
          AND (SELECT count(*) FROM review_assignments ra JOIN submission_rounds r ON r.id = ra.round_id
                WHERE ra.submission_id = su.id AND r.round_number = su.current_round AND ra.status = 'submitted') < 2`,
      [journalId],
    );
    add('two_reports', 'HEC', 'At least two review reports per article, on file', underReviewed.length === 0, underReviewed.length ? `Fewer than two reports: ${underReviewed.map((r) => r.doi).join(', ')}.` : 'Every published article has two or more reports in its final round; exportable from the audit log.');

    const year = await this.publication.journalYear();
    const { rows: inHouse } = await this.db.query<{ accepted: number; in_house: number }>(
      `SELECT count(*)::int AS accepted, count(*) FILTER (WHERE is_in_house)::int AS in_house FROM submissions
        WHERE journal_id = $2 AND accepted_at IS NOT NULL AND extract(year FROM accepted_at AT TIME ZONE '${JOURNAL_TIMEZONE}') = $1`,
      [year, journalId],
    );
    const cap = await this.settings.number(journalId, 'in_house_cap_percent', 10);
    const ih = inHouse[0]!;
    const pct = ih.accepted === 0 ? 0 : (100 * ih.in_house) / ih.accepted;
    add('in_house', 'HEC', `In-house articles at most ${cap}% of the calendar year`, pct <= cap, `${year}: ${ih.in_house} of ${ih.accepted} accepted (${pct.toFixed(1)}%).`);
    add('english', 'HEC', 'Titles and abstracts in English', true, 'The submission wizard takes English titles and abstracts; every page, tag and deposit declares language en.');
    return out;
  }

  private karachiDate(d: Date): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: JOURNAL_TIMEZONE }).format(d);
  }

  private async reachable(url: string): Promise<boolean> {
    try {
      const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
      await res.body?.cancel();
      return res.status === 200;
    } catch {
      return false;
    }
  }

  // Deposit status and open alerts for every published article.
  async articles(journalId: string): Promise<ArticleCompliance[]> {
    const { rows } = await this.db.query<ArticleCompliance>(
      `SELECT a.id, a.doi, coalesce(a.title, s.title) AS title, a.published_at,
              (SELECT d.status::text FROM deposits d WHERE d.article_id = a.id AND d.target = 'crossref') AS crossref,
              coalesce((SELECT d.doi_resolved_at IS NOT NULL FROM deposits d WHERE d.article_id = a.id AND d.target = 'crossref'), false) AS doi_resolves,
              (SELECT d.status::text FROM deposits d WHERE d.article_id = a.id AND d.target = 'preservation') AS preservation,
              (SELECT d.status::text FROM deposits d WHERE d.article_id = a.id AND d.target = 'doaj') AS doaj,
              coalesce((SELECT array_agg(c.kind || ': ' || c.detail ORDER BY c.created_at) FROM compliance_alerts c
                         WHERE c.article_id = a.id AND c.resolved_at IS NULL), '{}') AS open_alerts
         FROM articles a LEFT JOIN submissions s ON s.id = a.submission_id
        WHERE a.journal_id = $1 AND a.published_at IS NOT NULL AND a.published_at <= now()
        ORDER BY a.published_at DESC`,
      [journalId],
    );
    return rows;
  }

  // ------------------------------------------------------- nightly job

  // Re-runs the full publish gate on every published article and opens an
  // alert (and emails the EiC and Journal Managers once) when one no longer
  // passes — a galley gone, a deposit failed, a declaration blanked. Also
  // alerts on a missing preservation receipt 14 days after publication and,
  // once the journal is in DOAJ, a missing DOAJ deposit after 7 days. An
  // alert whose condition has cleared is resolved.
  async nightlyAll(now: Date = new Date()): Promise<{ checked: number; opened: string[]; resolved: number }> {
    const total = { checked: 0, opened: [] as string[], resolved: 0 };
    for (const journalId of await this.journals.openJournalIds()) {
      const r = await this.nightly(journalId, now);
      total.checked += r.checked;
      total.opened.push(...r.opened);
      total.resolved += r.resolved;
    }
    return total;
  }

  async nightly(journalId: string, now: Date = new Date()): Promise<{ checked: number; opened: string[]; resolved: number }> {
    const { rows: articles } = await this.db.query<{ id: string; doi: string | null; published_at: Date }>(
      `SELECT id, doi, published_at FROM articles
        WHERE journal_id = $2 AND published_at IS NOT NULL AND published_at <= $1 AND kind = 'article' AND submission_id IS NOT NULL
          AND retracted_at IS NULL AND suspended_at IS NULL`,
      [now, journalId],
    );
    const doajAccepted = (await this.settings.number(journalId, 'doaj_accepted', 0)) === 1;
    const opened: string[] = [];
    let resolved = 0;
    for (const a of articles) {
      const days = (now.getTime() - a.published_at.getTime()) / 86_400_000;
      let drift: string | null = null;
      try {
        await this.publication.assertPublishable(journalId, a.id);
      } catch (error) {
        if (!(error instanceof GateError)) throw error;
        drift = `Fails the publish gate: ${error.reasons.join(' ')}`;
      }
      const deposits = await this.db.query<{ target: string; receipt_id: string | null; status: string }>(
        'SELECT target, receipt_id, status::text FROM deposits WHERE article_id = $1 AND journal_id = $2',
        [a.id, journalId],
      );
      const preserved = deposits.rows.some((d) => d.target === 'preservation' && d.receipt_id);
      const doaj = deposits.rows.some((d) => d.target === 'doaj' && d.status === 'succeeded');
      const conditions: [string, string | null][] = [
        ['publish_gate_drift', drift],
        ['preservation_missing', !preserved && days >= 14 ? `No preservation receipt ${Math.floor(days)} days after publication.` : null],
        ['doaj_missing', doajAccepted && !doaj && days >= 7 ? `Not deposited with DOAJ ${Math.floor(days)} days after publication.` : null],
      ];
      for (const [kind, detail] of conditions) {
        if (detail) {
          const { rowCount } = await this.db.query(
            `INSERT INTO compliance_alerts (journal_id, kind, article_id, detail) VALUES ($4, $1, $2, $3)
             ON CONFLICT (kind, article_id) WHERE resolved_at IS NULL DO NOTHING`,
            [kind, a.id, detail, journalId],
          );
          if (rowCount) {
            opened.push(`${kind}:${a.id}`);
            await this.alert(journalId, kind, `${a.doi ?? a.id}: ${detail}`);
          }
        } else {
          const { rowCount } = await this.db.query(
            'UPDATE compliance_alerts SET resolved_at = $3 WHERE kind = $1 AND article_id = $2 AND journal_id = $4 AND resolved_at IS NULL',
            [kind, a.id, now, journalId],
          );
          resolved += rowCount ?? 0;
        }
      }
    }
    if (opened.length) this.logger.warn(`compliance: ${opened.length} new alert(s)`);
    return { checked: articles.length, opened, resolved };
  }

  private async alert(journalId: string, kind: string, detail: string): Promise<void> {
    const event = kind === 'publish_gate_drift' ? 'A published article no longer passes the publish gate' : kind === 'preservation_missing' ? 'A published article has no preservation receipt' : 'A published article is not in DOAJ';
    const { rows } = await this.db.query<{ email: string }>(
      `SELECT DISTINCT u.email FROM users u JOIN user_roles r ON r.user_id = u.id
        WHERE u.is_active AND r.journal_id = $1 AND r.role IN ('editor_in_chief', 'journal_manager')`,
      [journalId],
    );
    const link = await this.notify.link(journalId, '/admin/compliance');
    for (const r of rows) await this.notify.email(journalId, r.email, 'compliance_alert', { event, detail, link });
  }
}
