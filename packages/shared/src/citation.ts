// "Cite this article" (Phase 1R, from the prototype): APA 7, BibTeX and RIS,
// built from the published record. Pure functions; the article page renders
// them.

export interface CitationInput {
  title: string;
  authors: { given_name: string; family_name: string }[];
  // Year of publication; null only before an article is public.
  year: number | null;
  journal: string;
  volume: number | null;
  issue: number | null;
  first_page: number | null;
  last_page: number | null;
  doi: string | null;
  url: string;
  issn?: string | null;
  keywords?: string[];
}

// "Muhammad Ali" → "M. A.", "Jean-Paul" → "J.-P."
function initials(given: string): string {
  return given
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.split('-').map((part) => `${part.charAt(0).toUpperCase()}.`).join('-'))
    .join(' ');
}

function apaAuthors(authors: CitationInput['authors']): string {
  const names = authors.map((a) => `${a.family_name}, ${initials(a.given_name)}`);
  if (names.length === 0) return '';
  if (names.length === 1) return names[0]!;
  // APA 7: up to 20 names; beyond that the first 19, an ellipsis, the last.
  if (names.length > 20) return `${names.slice(0, 19).join(', ')}, … ${names.at(-1)}`;
  return `${names.slice(0, -1).join(', ')}, & ${names.at(-1)}`;
}

const doiUrl = (doi: string) => `https://doi.org/${doi}`;

// Plain text; the journal title and volume are italic in print, which a
// plain-text citation leaves to the reader's software.
export function citeApa(c: CitationInput): string {
  const authors = apaAuthors(c.authors);
  const year = c.year ?? 'n.d.';
  const title = c.title.trim().replace(/[.?!]$/, '');
  const pages = c.first_page !== null ? `, ${c.first_page}${c.last_page !== null && c.last_page !== c.first_page ? `–${c.last_page}` : ''}` : '';
  const where =
    c.volume !== null
      ? `${c.journal}, ${c.volume}${c.issue !== null ? `(${c.issue})` : ''}${pages}.`
      : `${c.journal}. Advance online publication.`;
  const link = c.doi ? doiUrl(c.doi) : c.url;
  return `${authors ? `${authors} ` : ''}(${year}). ${title}. ${where} ${link}`;
}

// BibTeX special characters, escaped so the entry compiles.
function tex(value: string): string {
  return value.replace(/\\/g, '\\textbackslash{}').replace(/([{}&%$#_])/g, '\\$1').replace(/~/g, '\\textasciitilde{}').replace(/\^/g, '\\textasciicircum{}');
}

// Key: first author's family name, year, first word of the title.
export function citationKey(c: CitationInput): string {
  const family = (c.authors[0]?.family_name ?? 'anon').normalize('NFKD').replace(/[^A-Za-z]/g, '').toLowerCase() || 'anon';
  const word = (c.title.normalize('NFKD').match(/[A-Za-z]{3,}/)?.[0] ?? 'article').toLowerCase();
  return `${family}${c.year ?? ''}${word}`;
}

export function citeBibtex(c: CitationInput): string {
  const fields: [string, string | number | null | undefined][] = [
    ['author', c.authors.map((a) => `${tex(a.family_name)}, ${tex(a.given_name)}`).join(' and ')],
    // Double braces keep the title's capitalisation.
    ['title', `{${tex(c.title)}}`],
    ['journal', tex(c.journal)],
    ['year', c.year],
    ['volume', c.volume],
    ['number', c.issue],
    ['pages', c.first_page !== null ? `${c.first_page}${c.last_page !== null ? `--${c.last_page}` : ''}` : null],
    ['issn', c.issn],
    ['doi', c.doi],
    ['url', c.url],
  ];
  const body = fields
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `  ${k} = {${v}}`)
    .join(',\n');
  return `@article{${citationKey(c)},\n${body}\n}\n`;
}

// RIS (Research Information Systems): "XX  - value" lines, CRLF, ending ER.
export function citeRis(c: CitationInput): string {
  const lines: [string, string | number | null | undefined][] = [
    ['TY', 'JOUR'],
    ...c.authors.map((a): [string, string] => ['AU', `${a.family_name}, ${a.given_name}`]),
    ['TI', c.title],
    ['JO', c.journal],
    ['PY', c.year],
    ['VL', c.volume],
    ['IS', c.issue],
    ['SP', c.first_page],
    ['EP', c.last_page],
    ['SN', c.issn],
    ['DO', c.doi],
    ['UR', c.url],
    ...(c.keywords ?? []).map((k): [string, string] => ['KW', k]),
  ];
  return (
    lines
      .filter(([, v]) => v !== null && v !== undefined && v !== '')
      .map(([tag, v]) => `${tag}  - ${String(v).replace(/\r?\n/g, ' ')}`)
      .join('\r\n') + '\r\nER  - \r\n'
  );
}
