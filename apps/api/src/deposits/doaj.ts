import type { CrossrefArticle } from './crossref-xml';

// DOAJ article metadata (API v4 IncomingAPIArticle; vendored schema at
// packages/shared/schemas/doaj/incoming-article.schema.json). Export only:
// uploading through the DOAJ API needs the journal to be accepted into DOAJ
// first (DELIVERY_PLAN Phase 4, month 12+).

export interface DoajArticle {
  bibjson: {
    title: string;
    abstract?: string;
    author?: { name: string; affiliation?: string; orcid_id?: string }[];
    identifier: { id: string; type: 'doi' | 'eissn' | 'pissn' }[];
    journal?: { volume?: string; number?: string; start_page?: string; end_page?: string; language?: string[] };
    keywords?: string[];
    link: { type: 'fulltext'; url: string; content_type: string }[];
    month: string;
    year: string;
  };
}

const ISSN = /^\d{4}-\d{3}[\dX]$/;

export function doajArticleJson(
  a: CrossrefArticle & { keywords: string[] },
  journal: { issnOnline: string | null; issnPrint: string | null },
): DoajArticle {
  const issns: DoajArticle['bibjson']['identifier'] = [];
  if (journal.issnOnline && ISSN.test(journal.issnOnline)) issns.push({ id: journal.issnOnline, type: 'eissn' });
  if (journal.issnPrint && ISSN.test(journal.issnPrint) && journal.issnPrint !== journal.issnOnline) issns.push({ id: journal.issnPrint, type: 'pissn' });
  const j: NonNullable<DoajArticle['bibjson']['journal']> = { language: ['EN'] };
  if (a.volume !== null) j.volume = String(a.volume);
  if (a.issue !== null) j.number = String(a.issue);
  if (a.firstPage !== null) j.start_page = String(a.firstPage);
  if (a.lastPage !== null) j.end_page = String(a.lastPage);
  return {
    bibjson: {
      title: a.title,
      ...(a.abstract ? { abstract: a.abstract } : {}),
      author: a.contributors.map((c) => ({
        name: `${c.given_name} ${c.family_name}`,
        ...(c.affiliation ? { affiliation: c.affiliation } : {}),
        ...(c.orcid ? { orcid_id: `https://orcid.org/${c.orcid}` } : {}),
      })),
      identifier: [{ id: a.doi, type: 'doi' }, ...issns],
      journal: j,
      // DOAJ allows at most six.
      ...(a.keywords.length ? { keywords: a.keywords.slice(0, 6) } : {}),
      link: [{ type: 'fulltext', url: a.resourceUrl, content_type: 'text/html' }],
      month: String(a.publishedAt.getUTCMonth() + 1),
      year: String(a.publishedAt.getUTCFullYear()),
    },
  };
}
