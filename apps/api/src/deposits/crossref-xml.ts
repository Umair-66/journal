import { el, text } from '../oai/xml';

// Crossref deposit XML for one journal article, schema 5.3.1
// (packages/shared/schemas/crossref/crossref5.3.1.xsd). Element order follows
// the XSD's sequences; CrossrefXml.validate() checks every document against
// the vendored schema before anything is sent.

export const CROSSREF_SCHEMA_VERSION = '5.3.1';
const NS = 'http://www.crossref.org/schema/5.3.1';
const CC_BY = 'https://creativecommons.org/licenses/by/4.0/';

export interface CrossrefArticle {
  doi: string;
  // The landing page the DOI resolves to.
  resourceUrl: string;
  title: string;
  abstract: string | null;
  contributors: { given_name: string; family_name: string; affiliation: string | null; orcid: string | null }[];
  publishedAt: Date;
  volume: number | null;
  issue: number | null;
  issueDoi: string | null;
  issueUrl: string | null;
  firstPage: number | null;
  lastPage: number | null;
  licence: string;
}

export interface CrossrefBatch {
  batchId: string;
  timestamp: Date;
  depositorName: string;
  depositorEmail: string;
  // The publisher of record (the publisher_name setting; a placeholder until set).
  registrant: string;
  journalTitle: string;
  issnOnline: string | null;
  issnPrint: string | null;
}

// Crossref's timestamp must increase with every deposit of the same DOI; a
// later deposit with a lower one is rejected. Milliseconds since the epoch do.
export function crossrefTimestamp(d: Date): string {
  return String(d.getTime());
}

function date(d: Date): string {
  return [text('month', String(d.getUTCMonth() + 1).padStart(2, '0')), text('day', String(d.getUTCDate()).padStart(2, '0')), text('year', d.getUTCFullYear())].join('');
}

const ISSN = /^\d{4}-\d{3}[\dX]$/;

export function crossrefDepositXml(batch: CrossrefBatch, a: CrossrefArticle): string {
  const issns = [
    batch.issnOnline && ISSN.test(batch.issnOnline) ? text('issn', batch.issnOnline, { media_type: 'electronic' }) : '',
    batch.issnPrint && ISSN.test(batch.issnPrint) && batch.issnPrint !== batch.issnOnline ? text('issn', batch.issnPrint, { media_type: 'print' }) : '',
  ];

  const issue =
    a.volume !== null
      ? el('journal_issue', {}, [
          el('publication_date', { media_type: 'online' }, date(a.publishedAt)),
          el('journal_volume', {}, text('volume', a.volume)),
          a.issue !== null ? text('issue', a.issue) : '',
          a.issueDoi && a.issueUrl ? el('doi_data', {}, [text('doi', a.issueDoi), text('resource', a.issueUrl)]) : '',
        ])
      : '';

  const contributors = a.contributors.length
    ? el(
        'contributors',
        {},
        a.contributors.map((c, i) =>
          el('person_name', { sequence: i === 0 ? 'first' : 'additional', contributor_role: 'author' }, [
            text('given_name', c.given_name),
            text('surname', c.family_name),
            c.affiliation ? el('affiliations', {}, el('institution', {}, text('institution_name', c.affiliation))) : '',
            c.orcid ? text('ORCID', `https://orcid.org/${c.orcid}`, { authenticated: 'false' }) : '',
          ]),
        ),
      )
    : '';

  const article = el('journal_article', { publication_type: 'full_text', language: 'en' }, [
    el('titles', {}, text('title', a.title)),
    contributors,
    a.abstract ? el('jats:abstract', {}, text('jats:p', a.abstract)) : '',
    el('publication_date', { media_type: 'online' }, date(a.publishedAt)),
    a.firstPage !== null ? el('pages', {}, [text('first_page', a.firstPage), a.lastPage !== null ? text('last_page', a.lastPage) : '']) : '',
    a.licence === 'CC BY 4.0'
      ? el('ai:program', { name: 'AccessIndicators' }, [el('ai:free_to_read'), text('ai:license_ref', CC_BY, { applies_to: 'vor' })])
      : '',
    el('doi_data', {}, [text('doi', a.doi), text('resource', a.resourceUrl)]),
  ]);

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    el(
      'doi_batch',
      {
        version: CROSSREF_SCHEMA_VERSION,
        xmlns: NS,
        'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
        'xsi:schemaLocation': `${NS} https://www.crossref.org/schemas/crossref5.3.1.xsd`,
        'xmlns:jats': 'http://www.ncbi.nlm.nih.gov/JATS1',
        'xmlns:ai': 'http://www.crossref.org/AccessIndicators.xsd',
      },
      [
        el('head', {}, [
          text('doi_batch_id', batch.batchId),
          text('timestamp', crossrefTimestamp(batch.timestamp)),
          el('depositor', {}, [text('depositor_name', batch.depositorName), text('email_address', batch.depositorEmail)]),
          text('registrant', batch.registrant),
        ]),
        el(
          'body',
          {},
          el('journal', {}, [
            el('journal_metadata', { language: 'en' }, [text('full_title', batch.journalTitle), ...issns]),
            issue,
            article,
          ]),
        ),
      ],
    )
  );
}
