import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  FEES_PAGE_SLUG,
  feesStatus,
  publishingModel,
  type ApiEnv,
  type BoardMember,
  type contactSchema,
  type PublicAnnouncement,
  type PublicBoardMember,
  type PublicArticle,
  PublicArticleSummary,
  PublicIssue,
  PublicIssueSummary,
  type SiteInfo,
} from '@jbi/shared';
import { API_ENV } from '../config';
import { Database } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { SettingsService } from '../settings/settings.service';
import { JournalsService } from '../tenancy/tenancy';
import { publicFileUrl } from '../storage/storage.service';

// Everything a reader can see. Only published content (published_at in the
// past) and only public fields: author names, affiliations and ORCID iDs are
// public once published; emails, ids and review data never are. Every read
// is of one journal (Phase 9): the one the site is served for.

// Suspended articles (Phase 1R) are out of public view until reinstated.
const PUBLISHED = 'a.published_at IS NOT NULL AND a.published_at <= now() AND a.suspended_at IS NULL';

const SUMMARY_SELECT = `
  a.slug, a.kind, coalesce(a.title, s.title) AS title, a.doi, a.published_at,
  sec.title AS section, s.article_type, i.volume, i.number AS issue,
  a.first_page, a.last_page, a.retracted_at IS NOT NULL AS retracted,
  coalesce((SELECT json_agg(json_build_object('given_name', c.given_name, 'family_name', c.family_name)
                            ORDER BY c.sort_order)
              FROM contributors c WHERE c.submission_id = a.submission_id AND c.journal_id = a.journal_id), '[]') AS authors`;

const SUMMARY_FROM = `
  FROM articles a
  LEFT JOIN submissions s ON s.id = a.submission_id AND s.journal_id = a.journal_id
  LEFT JOIN sections sec ON sec.id = s.section_id AND sec.journal_id = a.journal_id
  LEFT JOIN issues i ON i.id = a.issue_id AND i.journal_id = a.journal_id AND i.status = 'published'`;

interface SummaryRow extends Omit<PublicArticleSummary, 'published_at'> {
  published_at: Date;
}

// An allowlist: rows carry internal columns (ids, storage keys) that must
// never reach a public payload.
function summary(row: SummaryRow): PublicArticleSummary {
  return {
    slug: row.slug,
    kind: row.kind,
    title: row.title,
    authors: row.authors.map((a) => ({ given_name: a.given_name, family_name: a.family_name })),
    doi: row.doi,
    published_at: row.published_at.toISOString(),
    section: row.section,
    article_type: row.article_type,
    volume: row.volume,
    issue: row.issue,
    first_page: row.first_page,
    last_page: row.last_page,
    retracted: row.retracted,
  };
}

@Injectable()
export class PublicService {
  constructor(
    private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly notify: NotifyService,
    private readonly journals: JournalsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  // The fees page exists unless an admin has hidden it (show_fees_page).
  private async hidden(journalId: string): Promise<string[]> {
    return (await this.settings.flag(journalId, 'show_fees_page', true)) ? [] : [FEES_PAGE_SLUG];
  }

  async site(journalId: string): Promise<SiteInfo> {
    const s = await this.settings.all(journalId);
    const journal = await this.journals.byId(journalId);
    const str = (k: string) => String(s[k] ?? '');
    const { rows: policies } = await this.db.query<{ slug: string; title: string }>(
      `SELECT slug, title FROM site_pages WHERE journal_id = $2 AND kind = 'policy' AND slug <> ALL($1::text[]) ORDER BY sort_order, slug`,
      [await this.hidden(journalId), journalId],
    );
    const { rows: sections } = await this.db.query<SiteInfo['sections'][number]>(
      'SELECT id, slug, title, scope, subtopics FROM sections WHERE journal_id = $1 ORDER BY sort_order, id',
      [journalId],
    );
    return {
      journal: { slug: journal.slug, name: journal.name, short_code: journal.short_code },
      issn_online: str('issn_online'),
      issn_print: str('issn_print'),
      publisher_name: str('publisher_name'),
      publisher_street: str('publisher_street'),
      publisher_city: str('publisher_city'),
      publisher_country: str('publisher_country'),
      contact_email: str('contact_email'),
      funding_source: str('funding_source'),
      policies,
      sections,
      submissions_open: s.submissions_open !== false,
      show_fees_page: s.show_fees_page !== false,
      site_notice: str('site_notice'),
      publication_frequency: str('publication_frequency'),
      publishing_model: publishingModel(s.publishing_model),
      fees_status: feesStatus(s.fees_status),
    };
  }

  async page(journalId: string, slug: string) {
    const row = await this.db.one<{ slug: string; kind: string; title: string; body_markdown: string; updated_at: Date }>(
      'SELECT slug, kind, title, body_markdown, updated_at FROM site_pages WHERE slug = $1 AND journal_id = $2',
      [slug, journalId],
    );
    if (!row || (await this.hidden(journalId)).includes(slug)) throw new NotFoundException('No such page');
    return row;
  }

  // The public board (Phase 1R): what the admins keep in board_members, shown
  // members only, in their order. An allowlist; no email is stored at all.
  async boardMembers(journalId: string): Promise<PublicBoardMember[]> {
    const { rows } = await this.db.query<PublicBoardMember & { photo_key: string | null }>(
      `SELECT role_group, name, degrees, affiliation, country, orcid, expertise, bio, profile_url, photo_key
         FROM board_members WHERE journal_id = $1 AND visible ORDER BY ord, name`,
      [journalId],
    );
    return rows.map((r) => ({
      role_group: r.role_group,
      name: r.name,
      degrees: r.degrees,
      affiliation: r.affiliation,
      country: r.country,
      orcid: r.orcid,
      expertise: r.expertise,
      bio: r.bio,
      profile_url: r.profile_url,
      photo_url: r.photo_key ? publicFileUrl(this.env.PUBLIC_FILES_URL, r.photo_key) : null,
    }));
  }

  async announcements(journalId: string, limit = 50): Promise<PublicAnnouncement[]> {
    const { rows } = await this.db.query<PublicAnnouncement>(
      `SELECT id, title, body_markdown, published_on::text AS published_on FROM announcements
        WHERE journal_id = $2 AND visible AND published_on <= current_date
        ORDER BY published_on DESC, created_at DESC LIMIT $1`,
      [limit, journalId],
    );
    return rows;
  }

  // Stored for the admins' inbox, and sent to the editorial address once it
  // is a real one (it is a placeholder until set). The honeypot field must be
  // empty; a filled one is accepted silently and dropped.
  async contact(journalId: string, body: z.output<typeof contactSchema>, ip: string | undefined): Promise<void> {
    if (body.website) return;
    await this.db.query(
      'INSERT INTO contact_messages (journal_id, name, email, topic, message, ip_address) VALUES ($6, $1, $2, $3, $4, $5)',
      [body.name, body.email, body.topic, body.message, ip ?? null, journalId],
    );
    const to = String(await this.settings.get(journalId, 'contact_email', ''));
    if (z.email().safeParse(to).success) {
      await this.notify.email(journalId, to, 'contact_message', { name: body.name, email: body.email, topic: body.topic, message: body.message });
    }
  }

  // The consented editorial-role users (D-104). The public board page now
  // renders board_members instead (Phase 1R, boardMembers); this stays until
  // Uzair retires it.
  async board(journalId: string): Promise<BoardMember[]> {
    const { rows } = await this.db.query<BoardMember>(
      `SELECT u.given_name, u.family_name, u.degrees, u.affiliation, u.country, u.orcid, r.role, sec.title AS section
         FROM users u
         JOIN user_roles r ON r.user_id = u.id AND r.journal_id = $1 AND r.role IN ('editor_in_chief', 'journal_manager', 'section_editor')
         LEFT JOIN sections sec ON sec.id = r.section_id
        WHERE u.is_active AND u.board_listed_at IS NOT NULL
        ORDER BY CASE r.role WHEN 'editor_in_chief' THEN 0 WHEN 'journal_manager' THEN 1 ELSE 2 END,
                 sec.sort_order NULLS FIRST, u.family_name`,
      [journalId],
    );
    return rows;
  }

  async issues(journalId: string): Promise<PublicIssueSummary[]> {
    const { rows } = await this.db.query<PublicIssueSummary & { published_at: Date }>(
      `SELECT i.volume, i.number, i.year, i.title, i.published_at,
              (SELECT count(*)::int FROM articles a WHERE a.issue_id = i.id AND ${PUBLISHED}) AS article_count
         FROM issues i WHERE i.journal_id = $1 AND i.status = 'published'
        ORDER BY i.volume DESC, i.number DESC`,
      [journalId],
    );
    return rows.map((r) => ({ ...r, published_at: r.published_at.toISOString() }));
  }

  async issue(journalId: string, volume: number, number: number): Promise<PublicIssue> {
    const issue = await this.db.one<{ id: number; volume: number; number: number; year: number; title: string | null; published_at: Date; doi: string | null }>(
      `SELECT id, volume, number, year, title, published_at, doi FROM issues
        WHERE journal_id = $3 AND volume = $1 AND number = $2 AND status = 'published'`,
      [volume, number, journalId],
    );
    if (!issue) throw new NotFoundException('No such issue');
    const { rows } = await this.db.query<SummaryRow>(
      `SELECT ${SUMMARY_SELECT} ${SUMMARY_FROM}
        WHERE a.journal_id = $2 AND a.issue_id = $1 AND ${PUBLISHED}
        ORDER BY a.issue_position NULLS LAST, a.first_page NULLS LAST, a.published_at`,
      [issue.id, journalId],
    );
    const { id: _id, published_at, ...rest } = issue;
    return { ...rest, published_at: published_at.toISOString(), articles: rows.map(summary) };
  }

  async recent(journalId: string, limit = 10): Promise<PublicArticleSummary[]> {
    const { rows } = await this.db.query<SummaryRow>(
      `SELECT ${SUMMARY_SELECT} ${SUMMARY_FROM} WHERE a.journal_id = $2 AND ${PUBLISHED} ORDER BY a.published_at DESC LIMIT $1`,
      [limit, journalId],
    );
    return rows.map(summary);
  }

  async article(journalId: string, slug: string): Promise<PublicArticle> {
    const row = await this.db.one<
      SummaryRow & {
        id: string;
        submission_id: string | null;
        related_article_id: string | null;
        abstract: string | null;
        notice_text: string | null;
        keywords: string[] | null;
        licence: string;
        year: number | null;
        received_at: Date | null;
        accepted_at: Date | null;
        galley_key: string | null;
        retracted_at: Date | null;
        concern_at: Date | null;
        conflict_statement: string | null;
        funding_statement: string | null;
        data_statement: string | null;
        ethics_approval: string | null;
        biosafety_approval: string | null;
        ai_disclosure: string | null;
      }
    >(
      `SELECT ${SUMMARY_SELECT}, a.id, a.submission_id, a.related_article_id, s.abstract, a.notice_text,
              s.keywords, a.licence, i.year, s.submitted_at AS received_at, s.accepted_at, a.galley_key,
              a.retracted_at, a.concern_at,
              s.conflict_statement, s.funding_statement, s.data_statement, s.ethics_approval,
              s.biosafety_approval, s.ai_disclosure
       ${SUMMARY_FROM}
       WHERE a.journal_id = $2 AND a.slug = $1 AND ${PUBLISHED}`,
      [slug, journalId],
    );
    if (!row) throw new NotFoundException('No such article');

    const { rows: authors } = await this.db.query<PublicArticle['authors'][number]>(
      `SELECT given_name, family_name, affiliation, orcid, is_corresponding
         FROM contributors WHERE submission_id = $1 AND journal_id = $2 ORDER BY sort_order`,
      [row.submission_id, journalId],
    );
    const { rows: notices } = await this.db.query<{ slug: string; kind: PublicArticle['kind']; title: string; doi: string | null; published_at: Date }>(
      `SELECT a.slug, a.kind, a.title, a.doi, a.published_at FROM articles a
        WHERE a.journal_id = $2 AND a.related_article_id = $1 AND ${PUBLISHED} ORDER BY a.published_at`,
      [row.id, journalId],
    );
    const concerns = row.related_article_id
      ? await this.db.one<{ slug: string; title: string; doi: string | null }>(
          `SELECT a.slug, coalesce(a.title, s.title) AS title, a.doi
             FROM articles a LEFT JOIN submissions s ON s.id = a.submission_id WHERE a.id = $1 AND a.journal_id = $2`,
          [row.related_article_id, journalId],
        )
      : undefined;

    return {
      ...summary(row),
      authors,
      abstract: row.abstract,
      notice_text: row.notice_text,
      keywords: row.keywords ?? [],
      licence: row.licence,
      year: row.year,
      received_at: row.received_at?.toISOString() ?? null,
      accepted_at: row.accepted_at?.toISOString() ?? null,
      galley_url: row.galley_key ? publicFileUrl(this.env.PUBLIC_FILES_URL, row.galley_key) : null,
      declarations: row.submission_id
        ? {
            conflict_statement: row.conflict_statement,
            funding_statement: row.funding_statement,
            data_statement: row.data_statement,
            ethics_approval: row.ethics_approval,
            biosafety_approval: row.biosafety_approval,
            ai_disclosure: row.ai_disclosure,
          }
        : null,
      retracted_at: row.retracted_at?.toISOString() ?? null,
      concern_at: row.concern_at?.toISOString() ?? null,
      notices: notices.map((n) => ({ ...n, published_at: n.published_at.toISOString() })),
      concerns: concerns ?? null,
    };
  }

  // Postgres full-text search over title, abstract, keywords and author names
  // (articles.search_vector, refreshed on publication). websearch syntax:
  // quoted phrases, OR, and -exclusions work.
  async search(journalId: string, q: string): Promise<PublicArticleSummary[]> {
    const query = q.trim();
    if (query.length === 0) return [];
    if (query.length > 200) throw new BadRequestException('Search terms are too long');
    const { rows } = await this.db.query<SummaryRow>(
      `SELECT ${SUMMARY_SELECT} ${SUMMARY_FROM}
        CROSS JOIN LATERAL (SELECT websearch_to_tsquery('english', $1) || websearch_to_tsquery('simple', $1) AS query) q
        WHERE a.journal_id = $2 AND ${PUBLISHED} AND a.search_vector @@ q.query
        ORDER BY ts_rank(a.search_vector, q.query) DESC, a.published_at DESC
        LIMIT 50`,
      [query, journalId],
    );
    return rows.map(summary);
  }
}
