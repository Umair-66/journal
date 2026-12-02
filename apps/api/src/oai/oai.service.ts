import { Inject, Injectable } from '@nestjs/common';
import type { ApiEnv } from '@jbi/shared';
import { API_ENV } from '../config';
import { Database } from '../db/database';
import { SettingsService } from '../settings/settings.service';
import { JournalsService, type Journal } from '../tenancy/tenancy';
import { el, text } from './xml';

// OAI-PMH 2.0 (http://www.openarchives.org/OAI/openarchivesprotocol.html).
// Records are published articles and notices, Dublin Core (oai_dc), one set
// per section. A retracted article is reported as a deleted record (the
// article page itself stays online with its retraction banner).
//
// One repository per journal (Phase 9), at <journal domain>/oai: its
// records, its sets (its sections), and identifiers oai:<journal domain>:<slug>.
// Identifiers follow the journal's primary domain (JBI's is the placeholder
// jbi.example until its real domain is made primary, migration 020), so set
// the real domain before harvesters first see the repository.

export const PAGE_SIZE = 100;
const OAI_DC = {
  metadataPrefix: 'oai_dc',
  schema: 'http://www.openarchives.org/OAI/2.0/oai_dc.xsd',
  metadataNamespace: 'http://www.openarchives.org/OAI/2.0/oai_dc/',
};
const VERBS = ['Identify', 'ListMetadataFormats', 'ListSets', 'ListIdentifiers', 'ListRecords', 'GetRecord'] as const;
type Verb = (typeof VERBS)[number];

// Arguments each verb accepts: [required, optional, exclusive].
const ARGS: Record<Verb, { required: string[]; optional: string[]; exclusive?: string }> = {
  Identify: { required: [], optional: [] },
  ListMetadataFormats: { required: [], optional: ['identifier'] },
  ListSets: { required: [], optional: [], exclusive: 'resumptionToken' },
  ListIdentifiers: { required: ['metadataPrefix'], optional: ['from', 'until', 'set'], exclusive: 'resumptionToken' },
  ListRecords: { required: ['metadataPrefix'], optional: ['from', 'until', 'set'], exclusive: 'resumptionToken' },
  GetRecord: { required: ['identifier', 'metadataPrefix'], optional: [] },
};

type ErrorCode =
  | 'badArgument'
  | 'badResumptionToken'
  | 'badVerb'
  | 'cannotDisseminateFormat'
  | 'idDoesNotExist'
  | 'noRecordsMatch'
  | 'noMetadataFormats'
  | 'noSetHierarchy';

class OaiError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

interface Range {
  from?: Date;
  until?: Date;
  set?: string;
}

interface Token extends Range {
  offset: number;
}

interface RecordRow {
  id: string;
  slug: string;
  kind: string;
  title: string;
  abstract: string | null;
  notice_text: string | null;
  keywords: string[] | null;
  doi: string | null;
  published_at: Date;
  retracted_at: Date | null;
  deleted_at: Date | null;
  datestamp: Date;
  set_spec: string | null;
  section_title: string | null;
  article_type: string | null;
  licence: string;
  volume: number | null;
  issue: number | null;
  first_page: number | null;
  last_page: number | null;
  authors: { given_name: string; family_name: string }[];
  related_slug: string | null;
}

// "2026-10-01" or "2026-10-01T12:00:00Z" — and the granularity used.
function parseDate(value: string, arg: string): { date: Date; day: boolean } {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const second = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value);
  const date = new Date(day ? `${value}T00:00:00Z` : value);
  if ((!day && !second) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value.slice(0, 10)) {
    throw new OaiError('badArgument', `${arg} must be YYYY-MM-DD or YYYY-MM-DDThh:mm:ssZ`);
  }
  return { date, day };
}

// OAI datestamps: second granularity, UTC.
const stamp = (d: Date) => `${d.toISOString().slice(0, 19)}Z`;

@Injectable()
export class OaiService {
  // Records per page before a resumption token. A property so tests can page
  // through a handful of records.
  pageSize = PAGE_SIZE;

  constructor(
    private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly journals: JournalsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  private baseUrl(j: Journal) {
    return this.journals.link(j, '/oai');
  }

  identifier(j: Pick<Journal, 'primary_domain'>, slug: string) {
    return `oai:${j.primary_domain}:${slug}`;
  }

  // The whole response for a request: never throws; protocol errors are
  // part of the XML, as the spec requires.
  async handle(j: Journal, params: Record<string, string | string[] | undefined>, now = new Date()): Promise<string> {
    const verb = params.verb;
    let body: string;
    let requestAttrs: Record<string, string> = {};
    try {
      if (typeof verb !== 'string' || !(VERBS as readonly string[]).includes(verb)) {
        throw new OaiError('badVerb', Array.isArray(verb) ? 'verb given more than once' : 'Illegal or missing verb');
      }
      const args = this.validate(verb as Verb, params);
      requestAttrs = { verb, ...args };
      body = await this.dispatch(j, verb as Verb, args);
    } catch (error) {
      if (!(error instanceof OaiError)) throw error;
      // On badVerb and badArgument the request element carries no attributes.
      if (error.code === 'badVerb' || error.code === 'badArgument') requestAttrs = {};
      body = text('error', error.message, { code: error.code });
    }
    return (
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      el(
        'OAI-PMH',
        {
          xmlns: 'http://www.openarchives.org/OAI/2.0/',
          'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
          'xsi:schemaLocation': 'http://www.openarchives.org/OAI/2.0/ http://www.openarchives.org/OAI/2.0/OAI-PMH.xsd',
        },
        [text('responseDate', stamp(now)), text('request', this.baseUrl(j), requestAttrs), body],
      )
    );
  }

  private validate(verb: Verb, params: Record<string, string | string[] | undefined>): Record<string, string> {
    const spec = ARGS[verb];
    const args: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
      if (key === 'verb' || value === undefined) continue;
      if (Array.isArray(value)) throw new OaiError('badArgument', `${key} given more than once`);
      const allowed = [...spec.required, ...spec.optional, ...(spec.exclusive ? [spec.exclusive] : [])];
      if (!allowed.includes(key)) throw new OaiError('badArgument', `${verb} does not take ${key}`);
      args[key] = value;
    }
    if (spec.exclusive && args[spec.exclusive] !== undefined) {
      if (Object.keys(args).length > 1) throw new OaiError('badArgument', `${spec.exclusive} must be the only argument`);
      return args;
    }
    for (const r of spec.required) {
      if (args[r] === undefined || args[r] === '') throw new OaiError('badArgument', `${verb} requires ${r}`);
    }
    return args;
  }

  private async dispatch(j: Journal, verb: Verb, args: Record<string, string>): Promise<string> {
    switch (verb) {
      case 'Identify':
        return this.identify(j);
      case 'ListMetadataFormats':
        return this.listMetadataFormats(j, args.identifier);
      case 'ListSets':
        return this.listSets(j, args.resumptionToken);
      case 'GetRecord':
        return this.getRecord(j, args.identifier!, args.metadataPrefix!);
      case 'ListIdentifiers':
      case 'ListRecords':
        return this.list(j, verb, args);
    }
  }

  // ------------------------------------------------------------- verbs

  private async identify(j: Journal): Promise<string> {
    const earliest = await this.db.one<{ d: Date | null }>(
      `SELECT min(published_at) AS d FROM articles WHERE journal_id = $1 AND published_at IS NOT NULL AND published_at <= now()`,
      [j.id],
    );
    // OAI-PMH requires a real address. Until the journal's contact email is
    // set (it is a placeholder until then), use the platform's From address.
    const contact = String(await this.settings.get(j.id, 'contact_email', ''));
    const email = /^\S+@(\S+\.)+\S+$/.test(contact) ? contact : this.env.MAIL_FROM;
    return el('Identify', {}, [
      text('repositoryName', j.name),
      text('baseURL', this.baseUrl(j)),
      text('protocolVersion', '2.0'),
      text('adminEmail', email),
      text('earliestDatestamp', stamp(earliest?.d ?? new Date('2026-01-01T00:00:00Z'))),
      text('deletedRecord', 'persistent'),
      text('granularity', 'YYYY-MM-DDThh:mm:ssZ'),
      el('description', {}, [
        el(
          'oai-identifier',
          {
            xmlns: 'http://www.openarchives.org/OAI/2.0/oai-identifier',
            'xsi:schemaLocation': 'http://www.openarchives.org/OAI/2.0/oai-identifier http://www.openarchives.org/OAI/2.0/oai-identifier.xsd',
          },
          [
            text('scheme', 'oai'),
            text('repositoryIdentifier', j.primary_domain),
            text('delimiter', ':'),
            text('sampleIdentifier', this.identifier(j, `${j.slug}.v1i1.1`)),
          ],
        ),
      ]),
    ]);
  }

  private async listMetadataFormats(j: Journal, identifier?: string): Promise<string> {
    if (identifier !== undefined) await this.record(j, identifier);
    return el('ListMetadataFormats', {}, [
      el('metadataFormat', {}, [
        text('metadataPrefix', OAI_DC.metadataPrefix),
        text('schema', OAI_DC.schema),
        text('metadataNamespace', OAI_DC.metadataNamespace),
      ]),
    ]);
  }

  private async listSets(j: Journal, token?: string): Promise<string> {
    if (token !== undefined) throw new OaiError('badResumptionToken', 'The set list is complete in one response');
    const { rows } = await this.db.query<{ slug: string; title: string; scope: string }>(
      'SELECT slug, title, scope FROM sections WHERE journal_id = $1 ORDER BY sort_order, id',
      [j.id],
    );
    return el(
      'ListSets',
      {},
      rows.map((s) =>
        el('set', {}, [
          text('setSpec', s.slug),
          text('setName', s.title),
          el('setDescription', {}, [
            el(
              'oai_dc:dc',
              {
                'xmlns:oai_dc': OAI_DC.metadataNamespace,
                'xmlns:dc': 'http://purl.org/dc/elements/1.1/',
                'xsi:schemaLocation': `${OAI_DC.metadataNamespace} ${OAI_DC.schema}`,
              },
              [text('dc:description', s.scope)],
            ),
          ]),
        ]),
      ),
    );
  }

  private async getRecord(j: Journal, identifier: string, prefix: string): Promise<string> {
    this.assertPrefix(prefix);
    const row = await this.record(j, identifier);
    return el('GetRecord', {}, [await this.recordXml(j, row)]);
  }

  private async list(j: Journal, verb: 'ListIdentifiers' | 'ListRecords', args: Record<string, string>): Promise<string> {
    let range: Token;
    if (args.resumptionToken !== undefined) {
      range = this.decodeToken(args.resumptionToken);
    } else {
      this.assertPrefix(args.metadataPrefix!);
      range = { ...this.range(args), offset: 0 };
    }
    if (range.set !== undefined) {
      const set = await this.db.one('SELECT 1 FROM sections WHERE slug = $1 AND journal_id = $2', [range.set, j.id]);
      if (!set) throw new OaiError('noRecordsMatch', 'No such set');
    }
    const { rows, total } = await this.query(j, range, this.pageSize, range.offset);
    if (total === 0) throw new OaiError('noRecordsMatch', 'No records match the request');
    if (rows.length === 0) throw new OaiError('badResumptionToken', 'The resumption token is past the end of the list');

    const items =
      verb === 'ListIdentifiers' ? rows.map((r) => this.header(j, r)) : await Promise.all(rows.map((r) => this.recordXml(j, r)));
    const next = range.offset + rows.length;
    // Per the spec: a token on every incomplete page; an empty token on the
    // last page of a list that needed tokens.
    const token =
      next < total
        ? text('resumptionToken', this.encodeToken({ ...range, offset: next }), { completeListSize: total, cursor: range.offset })
        : range.offset > 0
          ? el('resumptionToken', { completeListSize: total, cursor: range.offset })
          : '';
    return el(verb, {}, [...items, token]);
  }

  // ----------------------------------------------------------- records

  private assertPrefix(prefix: string) {
    if (prefix !== OAI_DC.metadataPrefix) throw new OaiError('cannotDisseminateFormat', `Only ${OAI_DC.metadataPrefix} is available`);
  }

  private range(args: Record<string, string>): Range {
    const from = args.from !== undefined ? parseDate(args.from, 'from') : undefined;
    const until = args.until !== undefined ? parseDate(args.until, 'until') : undefined;
    if (from && until && from.day !== until.day) throw new OaiError('badArgument', 'from and until must use the same granularity');
    // A day-granularity until includes the whole day.
    const untilDate = until ? (until.day ? new Date(until.date.getTime() + 86_399_000) : until.date) : undefined;
    if (from && untilDate && from.date > untilDate) throw new OaiError('badArgument', 'from is after until');
    return { from: from?.date, until: untilDate, set: args.set };
  }

  private query(j: Journal, range: Range, limit: number, offset: number) {
    const where = `
      a.journal_id = $4 AND a.published_at IS NOT NULL AND a.published_at <= now()
      AND ($1::timestamptz IS NULL OR coalesce(a.retracted_at, a.suspended_at, a.published_at) >= $1)
      AND ($2::timestamptz IS NULL OR coalesce(a.retracted_at, a.suspended_at, a.published_at) <= $2)
      AND ($3::text IS NULL OR coalesce(sec.slug, osec.slug) = $3)`;
    const from = `
      FROM articles a
      LEFT JOIN submissions s ON s.id = a.submission_id AND s.journal_id = a.journal_id
      LEFT JOIN sections sec ON sec.id = s.section_id AND sec.journal_id = a.journal_id
      LEFT JOIN articles orig ON orig.id = a.related_article_id AND orig.journal_id = a.journal_id
      LEFT JOIN submissions os ON os.id = orig.submission_id AND os.journal_id = a.journal_id
      LEFT JOIN sections osec ON osec.id = os.section_id AND osec.journal_id = a.journal_id
      LEFT JOIN issues i ON i.id = a.issue_id AND i.journal_id = a.journal_id AND i.status = 'published'`;
    const params = [range.from ?? null, range.until ?? null, range.set ?? null, j.id];
    return Promise.all([
      this.db.query<RecordRow>(
        `SELECT ${RECORD_SELECT} ${from} WHERE ${where}
          ORDER BY coalesce(a.retracted_at, a.suspended_at, a.published_at), a.id
          LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
      this.db.one<{ n: number }>(`SELECT count(*)::int AS n ${from} WHERE ${where}`, params),
    ]).then(([r, c]) => ({ rows: r.rows, total: c!.n }));
  }

  private async record(j: Journal, identifier: string): Promise<RecordRow> {
    const prefix = `oai:${j.primary_domain}:`;
    const slug = identifier.startsWith(prefix) ? identifier.slice(prefix.length) : null;
    const row = slug
      ? await this.db.one<RecordRow>(
          `SELECT ${RECORD_SELECT}
             FROM articles a
             LEFT JOIN submissions s ON s.id = a.submission_id
             LEFT JOIN sections sec ON sec.id = s.section_id
             LEFT JOIN articles orig ON orig.id = a.related_article_id
             LEFT JOIN submissions os ON os.id = orig.submission_id
             LEFT JOIN sections osec ON osec.id = os.section_id
             LEFT JOIN issues i ON i.id = a.issue_id AND i.status = 'published'
            WHERE a.journal_id = $2 AND a.slug = $1 AND a.published_at IS NOT NULL AND a.published_at <= now()`,
          [slug, j.id],
        )
      : undefined;
    if (!row) throw new OaiError('idDoesNotExist', `No record ${identifier}`);
    return row;
  }

  private header(j: Journal, r: RecordRow): string {
    return el('header', r.deleted_at ? { status: 'deleted' } : {}, [
      text('identifier', this.identifier(j, r.slug)),
      text('datestamp', stamp(r.datestamp)),
      ...(r.set_spec ? [text('setSpec', r.set_spec)] : []),
    ]);
  }

  private async recordXml(j: Journal, r: RecordRow): Promise<string> {
    // A deleted record has a header and nothing else.
    if (r.deleted_at) return el('record', {}, [this.header(j, r)]);
    return el('record', {}, [this.header(j, r), el('metadata', {}, [await this.dublinCore(j, r)])]);
  }

  // Dublin Core for one article or notice. Creators "Family, Given".
  private async dublinCore(j: Journal, r: RecordRow): Promise<string> {
    const site = await this.settings.all(j.id);
    const issn = (k: string) => String(site[k] ?? '0000-0000'); // preflight-allow: fallback if the setting is missing
    const articleUrl = this.journals.link(j, `/articles/${r.slug}`);
    const citation = [
      j.name,
      r.volume !== null ? `Vol. ${r.volume}, No. ${r.issue}` : null,
      r.first_page !== null ? `pp. ${r.first_page}–${r.last_page}` : null,
    ]
      .filter(Boolean)
      .join('; ');
    const parts: string[] = [
      text('dc:title', r.title),
      ...r.authors.map((a) => text('dc:creator', `${a.family_name}, ${a.given_name}`)),
      ...(r.keywords ?? []).map((k) => text('dc:subject', k)),
      ...(r.section_title ? [text('dc:subject', r.section_title)] : []),
      ...(r.abstract ?? r.notice_text ? [text('dc:description', (r.abstract ?? r.notice_text)!)] : []),
      text('dc:publisher', String(site.publisher_name ?? '[Publisher name]')), // preflight-allow: fallback if the setting is missing
      text('dc:date', r.published_at.toISOString().slice(0, 10)),
      text('dc:type', 'Text'),
      text('dc:type', r.kind === 'article' ? 'info:eu-repo/semantics/article' : 'info:eu-repo/semantics/other'),
      text('dc:format', 'application/pdf'),
      text('dc:identifier', articleUrl),
      ...(r.doi ? [text('dc:identifier', `https://doi.org/${r.doi}`)] : []),
      text('dc:source', citation),
      text('dc:source', `ISSN ${issn('issn_online')}`),
      text('dc:language', 'en'),
      ...(r.related_slug ? [text('dc:relation', this.journals.link(j, `/articles/${r.related_slug}`))] : []),
      // No licence set (R5): no rights statement, rather than an empty one.
      ...(r.licence ? [text('dc:rights', r.licence === 'CC BY 4.0' ? 'https://creativecommons.org/licenses/by/4.0/' : r.licence)] : []),
    ];
    return el(
      'oai_dc:dc',
      {
        'xmlns:oai_dc': OAI_DC.metadataNamespace,
        'xmlns:dc': 'http://purl.org/dc/elements/1.1/',
        'xsi:schemaLocation': `${OAI_DC.metadataNamespace} ${OAI_DC.schema}`,
      },
      parts,
    );
  }

  // ------------------------------------------------------ resumption

  // Stateless tokens: the query and the offset, base64url-encoded. Any token
  // that does not decode to that shape is badResumptionToken.
  private encodeToken(t: Token): string {
    return Buffer.from(
      JSON.stringify({ o: t.offset, f: t.from?.toISOString(), u: t.until?.toISOString(), s: t.set }),
    ).toString('base64url');
  }

  private decodeToken(token: string): Token {
    try {
      const raw = JSON.parse(Buffer.from(token, 'base64url').toString('utf8')) as Record<string, unknown>;
      const offset = raw.o;
      if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0) throw new Error('offset');
      const date = (v: unknown) => {
        if (v === undefined) return undefined;
        const d = new Date(String(v));
        if (Number.isNaN(d.getTime())) throw new Error('date');
        return d;
      };
      if (raw.s !== undefined && typeof raw.s !== 'string') throw new Error('set');
      return { offset, from: date(raw.f), until: date(raw.u), set: raw.s as string | undefined };
    } catch {
      throw new OaiError('badResumptionToken', 'The resumption token is invalid');
    }
  }
}

const RECORD_SELECT = `
  a.id, a.slug, a.kind::text, coalesce(a.title, s.title) AS title, s.abstract, a.notice_text, s.keywords, a.doi,
  a.published_at, a.retracted_at,
  -- deleted: retracted, or suspended (Phase 1R) while it is
  coalesce(a.retracted_at, a.suspended_at) AS deleted_at,
  coalesce(a.retracted_at, a.suspended_at, a.published_at) AS datestamp,
  coalesce(sec.slug, osec.slug) AS set_spec, coalesce(sec.title, osec.title) AS section_title,
  s.article_type::text, a.licence, i.volume, i.number AS issue, a.first_page, a.last_page,
  coalesce((SELECT json_agg(json_build_object('given_name', c.given_name, 'family_name', c.family_name) ORDER BY c.sort_order)
              FROM contributors c WHERE c.submission_id = a.submission_id AND c.journal_id = a.journal_id), '[]') AS authors,
  orig.slug AS related_slug`;

