import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REQUIRED_SCHOLAR_TAGS, type PublicArticle } from '@jbi/shared';

vi.mock('server-only', () => ({}));

// Google Scholar tags on the article page, compared with the known-good shape:
// the <head> of a live OJS article page in a DOAJ-listed journal
// (fixtures/scholar-head.html, D-180). A tag added to or dropped from the page
// fails this test.

const FIXTURE = readFileSync(new URL('./fixtures/scholar-head.html', import.meta.url), 'utf8');

// Where this journal deliberately differs from the OJS 2 fixture (D-180):
// OJS 2 writes citation_date, the current guideline name is
// citation_publication_date (Scholar accepts both); institutions are not
// emitted (see packages/shared/src/scholar.ts).
const RENAMED: Record<string, string> = { citation_date: 'citation_publication_date' };
const NOT_EMITTED = new Set(['citation_author_institution']);

function fixtureTagSet(): string[] {
  const names = [...FIXTURE.matchAll(/<meta\s+name="(citation_[a-z_]+)"/g)].map((m) => RENAMED[m[1]!] ?? m[1]!);
  return [...new Set(names)].filter((n) => !NOT_EMITTED.has(n)).sort();
}

const article: PublicArticle = {
  slug: 'jbi.v1i1.1',
  kind: 'article',
  title: 'Heat tolerance loci in wheat',
  authors: [
    { given_name: 'Ayesha', family_name: 'Malik', affiliation: 'UAF', orcid: '0000-0002-1825-0097', is_corresponding: true },
    { given_name: 'Bilal', family_name: 'Ahmed', affiliation: 'NIAB', orcid: '0000-0002-1694-233X', is_corresponding: false },
  ],
  doi: '10.XXXXX/jbi.v1i1.1',
  published_at: '2026-09-01T00:00:00Z',
  section: 'Crop genetics and genomics',
  article_type: 'research_article',
  volume: 1,
  issue: 1,
  first_page: 1,
  last_page: 12,
  retracted: false,
  abstract: 'We mapped heat tolerance loci across 300 landraces.',
  notice_text: null,
  keywords: ['wheat', 'heat'],
  licence: 'CC BY 4.0',
  year: 2026,
  received_at: '2026-05-01T00:00:00Z',
  accepted_at: '2026-08-01T00:00:00Z',
  galley_url: 'http://localhost:9000/jbi-public/galleys/28aa8181-3c1c-4a39-8c4e-7d2f2b0d9a11.pdf',
  declarations: null,
  retracted_at: null,
  concern_at: null,
  notices: [],
  concerns: null,
};

let current: PublicArticle;

beforeEach(() => {
  current = article;
  vi.stubEnv('API_URL', 'http://api.test');
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://web.test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string) => {
      const path = new URL(String(input)).pathname;
      if (path === '/public/site') return Response.json({ journal: { slug: 'jbi', name: 'Journal of Bioscience Integration', short_code: 'JBI' }, issn_online: '0000-0000', issn_print: '0000-0000', policies: [], sections: [] });
      if (path === '/public/articles/jbi.v1i1.1') return Response.json(current);
      return new Response('not found', { status: 404 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// The page's metadata, flattened back into the <meta> tags Next renders.
async function emitted(): Promise<[string, string][]> {
  const { generateMetadata } = await import('../app/articles/[slug]/page');
  const meta = await generateMetadata({ params: Promise.resolve({ slug: 'jbi.v1i1.1' }) });
  return Object.entries(meta.other ?? {}).flatMap(([name, v]) => (Array.isArray(v) ? v : [v]).map((c) => [name, String(c)] as [string, string]));
}

describe('Google Scholar citation_* tags on the article page', () => {
  it('the fixture is a real OJS head with the full Scholar tag set', () => {
    expect(fixtureTagSet()).toEqual(expect.arrayContaining([...REQUIRED_SCHOLAR_TAGS]));
  });

  it('emits exactly the fixture tag set (snapshot: fails on drift)', async () => {
    const names = [...new Set((await emitted()).map(([n]) => n))].sort();
    expect(names).toEqual(fixtureTagSet());
    expect(names).toMatchInlineSnapshot(`
      [
        "citation_abstract_html_url",
        "citation_author",
        "citation_doi",
        "citation_firstpage",
        "citation_issn",
        "citation_issue",
        "citation_journal_title",
        "citation_keywords",
        "citation_language",
        "citation_lastpage",
        "citation_pdf_url",
        "citation_publication_date",
        "citation_title",
        "citation_volume",
      ]
    `);
  });

  it('formats the values as Scholar expects', async () => {
    const tags = await emitted();
    const one = (n: string) => tags.filter(([name]) => name === n).map(([, c]) => c);
    expect(one('citation_author')).toEqual(['Malik, Ayesha', 'Ahmed, Bilal']); // one per contributor, in order
    expect(one('citation_publication_date')).toEqual(['2026/09/01']);
    expect(one('citation_journal_title')).toEqual(['Journal of Bioscience Integration']);
    expect(one('citation_issn')).toEqual(['0000-0000']); // the placeholder, never an invented number
    expect(one('citation_doi')).toEqual(['10.XXXXX/jbi.v1i1.1']);
    expect(one('citation_language')).toEqual(['en']);
    expect(one('citation_abstract_html_url')).toEqual(['http://web.test/articles/jbi.v1i1.1']);
    expect([one('citation_volume'), one('citation_issue'), one('citation_firstpage'), one('citation_lastpage')]).toEqual([['1'], ['1'], ['1'], ['12']]);
  });

  it('citation_pdf_url is absolute and points at the galley in the public bucket', async () => {
    const [pdf] = (await emitted()).filter(([n]) => n === 'citation_pdf_url').map(([, c]) => c);
    const url = new URL(pdf!);
    expect(url.protocol).toMatch(/^https?:$/);
    expect(url.pathname).toMatch(/^\/jbi-public\/galleys\/[0-9a-f-]{36}\.pdf$/);
  });

  it('an online-first article carries every required tag but no volume, issue or pages', async () => {
    current = { ...article, volume: null, issue: null, first_page: null, last_page: null };
    const names = new Set((await emitted()).map(([n]) => n));
    for (const t of REQUIRED_SCHOLAR_TAGS) expect(names).toContain(t);
    for (const t of ['citation_volume', 'citation_issue', 'citation_firstpage', 'citation_lastpage']) expect(names).not.toContain(t);
  });
});
