// Google Scholar citation_* tags (DELIVERY_PLAN 4, "Google Scholar"). One
// function builds them, for both the article page and the publish gate, so a
// gate that passes means the page will carry every required tag.
//
// Scholar's inclusion guidelines: one citation_author per author, in order;
// dates as YYYY/MM/DD; citation_pdf_url must be fetchable anonymously, with no
// redirect or login page. A failure here is silent — the article is simply
// never indexed — which is why the gate checks it.
//
// Not emitted: citation_author_institution. Next's metadata API groups
// repeated tags by name, which would separate each institution from its
// author; Scholar pairs them by order, so a wrong pairing is worse than none.

export const ARTICLE_LANGUAGE = 'en';

export interface ScholarInput {
  // The journal's name (Phase 9: each journal on the platform has its own).
  journal_title: string;
  title: string | null;
  authors: { given_name: string; family_name: string }[];
  // The publication date; for an article not yet published, the date it would be.
  published_at: string | Date | null;
  volume: number | null;
  issue: number | null;
  first_page: number | null;
  last_page: number | null;
  doi: string | null;
  pdf_url: string | null;
  abstract_html_url: string | null;
  issn_online: string | null;
  issn_print: string | null;
  keywords: string[];
}

// Tags an article must carry to be indexed. Volume, issue and pages are
// emitted when known; an online-first article has none yet (Scholar treats
// them as optional), so they are not required.
export const REQUIRED_SCHOLAR_TAGS = [
  'citation_title',
  'citation_author',
  'citation_publication_date',
  'citation_journal_title',
  'citation_issn',
  'citation_doi',
  'citation_pdf_url',
  'citation_language',
  'citation_abstract_html_url',
] as const;

export type ScholarTag = [name: string, content: string];

export function scholarDate(d: string | Date): string {
  const iso = (typeof d === 'string' ? new Date(d) : d).toISOString();
  return iso.slice(0, 10).replaceAll('-', '/');
}

const present = (s: string | null | undefined): s is string => typeof s === 'string' && s.trim().length > 0;

export function scholarTags(a: ScholarInput): ScholarTag[] {
  const tags: ScholarTag[] = [];
  const add = (name: string, value: string | number | null | undefined) => {
    if (value !== null && value !== undefined && present(String(value))) tags.push([name, String(value).trim()]);
  };
  add('citation_title', a.title);
  for (const au of a.authors) {
    if (!present(au.family_name) || !present(au.given_name)) continue;
    add('citation_author', `${au.family_name.trim()}, ${au.given_name.trim()}`);
  }
  if (a.published_at) add('citation_publication_date', scholarDate(a.published_at));
  add('citation_journal_title', a.journal_title);
  // One tag per ISSN; both are the same placeholder until assigned, so dedupe.
  for (const issn of new Set([a.issn_online, a.issn_print].filter(present))) add('citation_issn', issn);
  add('citation_volume', a.volume);
  add('citation_issue', a.issue);
  add('citation_firstpage', a.first_page);
  add('citation_lastpage', a.last_page);
  add('citation_doi', a.doi);
  add('citation_pdf_url', a.pdf_url);
  add('citation_language', ARTICLE_LANGUAGE);
  add('citation_abstract_html_url', a.abstract_html_url);
  if (a.keywords.length > 0) add('citation_keywords', a.keywords.join('; '));
  return tags;
}

// The required tags this article would not carry. Empty means indexable.
export function missingScholarTags(a: ScholarInput): string[] {
  const names = new Set(scholarTags(a).map(([n]) => n));
  const missing: string[] = REQUIRED_SCHOLAR_TAGS.filter((t) => !names.has(t));
  for (const [name, value] of scholarTags(a)) {
    if ((name === 'citation_pdf_url' || name === 'citation_abstract_html_url') && !/^https?:\/\//.test(value)) missing.push(`${name} (not absolute)`);
  }
  return missing;
}
