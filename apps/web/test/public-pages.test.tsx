import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicArticle, PublicArticleSummary, PublicIssue, SiteInfo } from '@jbi/shared';

vi.mock('server-only', () => ({}));

// Render tests for every public route. Each page is an async server
// component; it is awaited with its params and rendered to static HTML, with
// the api answered from fixtures.

const site: SiteInfo = {
  journal: { slug: 'jbi', name: 'Journal of Bioscience Integration', short_code: 'JBI' },
  issn_online: '0000-0000',
  issn_print: '0000-0000',
  publisher_name: '[Publisher name]',
  publisher_street: '[Street address]',
  publisher_city: '[City]',
  publisher_country: 'Pakistan',
  contact_email: '[Contact email]',
  funding_source: '[Funding source]',
  policies: [
    { slug: 'peer-review', title: 'Peer review policy' },
    { slug: 'fees', title: 'Fees and funding' },
  ],
  sections: [{ id: 1, slug: 'crop-genetics-genomics', title: 'Crop genetics and genomics', scope: 'GWAS, QTL mapping' }],
};

const summary: PublicArticleSummary = {
  slug: 'jbi.v1i1.1',
  kind: 'article',
  title: 'Heat tolerance loci in wheat',
  authors: [{ given_name: 'Ayesha', family_name: 'Malik' }],
  doi: '10.XXXXX/jbi.v1i1.1',
  published_at: '2026-09-01T00:00:00Z',
  section: 'Crop genetics and genomics',
  article_type: 'research_article',
  volume: 1,
  issue: 1,
  first_page: 1,
  last_page: 12,
  retracted: false,
};

const issue: PublicIssue = {
  volume: 1,
  number: 1,
  year: 2026,
  title: null,
  published_at: '2026-09-30T00:00:00Z',
  doi: null,
  articles: [summary],
};

const article: PublicArticle = {
  ...summary,
  authors: [{ given_name: 'Ayesha', family_name: 'Malik', affiliation: 'UAF', orcid: '0000-0002-1825-0097', is_corresponding: true }],
  abstract: 'We mapped heat tolerance loci across 300 landraces.',
  notice_text: null,
  keywords: ['wheat', 'heat'],
  licence: 'CC BY 4.0',
  year: 2026,
  received_at: '2026-05-01T00:00:00Z',
  accepted_at: '2026-08-01T00:00:00Z',
  galley_url: 'http://files.test/jbi-public/galleys/x.pdf',
  declarations: {
    conflict_statement: 'None declared.',
    funding_statement: 'Grant 1.',
    data_statement: 'NCBI PRJNA1.',
    ethics_approval: 'Not applicable.',
    biosafety_approval: 'Not applicable.',
    ai_disclosure: 'None.',
  },
  retracted_at: null,
  concern_at: null,
  notices: [],
  concerns: null,
};

const policy = { slug: 'fees', kind: 'policy', title: 'Fees and funding', body_markdown: '> [DRAFT — needs EiC approval]\n\nNo **APC**.', updated_at: '2026-10-01T00:00:00Z' };

let routes: Record<string, unknown>;

beforeEach(() => {
  vi.stubEnv('API_URL', 'http://api.test');
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://web.test');
  routes = {
    '/public/site': site,
    '/public/home': { latest_issue: issue, recent: [summary, { ...summary, slug: 'of', title: 'Online first paper', volume: null, issue: null }] },
    '/public/pages/aims-and-scope': { ...policy, slug: 'aims-and-scope', kind: 'page', title: 'Aims and scope', body_markdown: 'JBI publishes **plant science**.' },
    '/public/pages/author-guidelines': { ...policy, kind: 'page', title: 'Author guidelines', body_markdown: '## Before you submit\n\nAnonymise.' },
    '/public/pages/fees': policy,
    '/public/board': [
      { given_name: 'Zainab', family_name: 'Akhtar', degrees: 'PhD', affiliation: 'UAF', country: 'PK', orcid: '0000-0001-5109-3700', role: 'editor_in_chief', section: null },
      { given_name: 'Omar', family_name: 'Iqbal', degrees: null, affiliation: 'NIAB', country: 'PK', orcid: '0000-0002-1694-233X', role: 'section_editor', section: 'Plant protection' },
    ],
    // Phase 1R: the board page renders board_members.
    '/public/board-members': [
      { role_group: 'Editor-in-Chief', name: 'Zainab Akhtar', degrees: 'PhD', affiliation: 'UAF', country: 'PK', orcid: '0000-0001-5109-3700', expertise: '', bio: '', profile_url: '', photo_url: null },
      { role_group: 'Section Editor', name: 'Omar Iqbal', degrees: null, affiliation: 'NIAB', country: 'PK', orcid: '0000-0002-1694-233X', expertise: 'Plant protection', bio: '', profile_url: '', photo_url: null },
    ],
    '/public/article-types': [{ article_type: 'research_article', label: 'Research article', min_words: 4000, max_words: 7000, abstract_words: 250, notes: 'Structured abstract.' }],
    '/public/checklist': [{ key: 'anonymised', text: 'The main manuscript contains no author names.' }],
    '/public/issues': [{ volume: 1, number: 1, year: 2026, title: null, published_at: '2026-09-30T00:00:00Z', article_count: 1 }],
    '/public/issues/1/1': issue,
    '/public/articles/jbi.v1i1.1': article,
    '/public/search': [summary],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string) => {
      const url = new URL(String(input));
      const body = routes[url.pathname];
      return body === undefined ? new Response('not found', { status: 404 }) : Response.json(body);
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function render(load: () => Promise<{ default: (props: never) => Promise<React.ReactElement> }>, props: object = {}) {
  const Page = (await load()).default as (p: object) => Promise<React.ReactElement>;
  return renderToStaticMarkup(await Page(props));
}

const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) });
const search = <T extends object>(p: T) => ({ searchParams: Promise.resolve(p) });

describe('public routes render server-side', () => {
  it('/ — current issue and online-first articles', async () => {
    const html = await render(() => import('../app/page'));
    expect(html).toContain('Journal of Bioscience Integration');
    expect(html).toContain('Current issue: Vol. 1, No. 1 (2026)');
    expect(html).toContain('Heat tolerance loci in wheat');
    expect(html).toContain('Online first paper');
  });

  it('/about/aims-and-scope — page text and every section', async () => {
    const html = await render(() => import('../app/about/aims-and-scope/page'));
    expect(html).toContain('<strong>plant science</strong>');
    expect(html).toContain('Crop genetics and genomics');
  });

  it('/about/editorial-board — name, degrees, affiliation and ORCID', async () => {
    const html = await render(() => import('../app/about/editorial-board/page'));
    expect(html).toContain('Zainab Akhtar, PhD');
    expect(html).toContain('Editor-in-Chief');
    expect(html).toContain('https://orcid.org/0000-0001-5109-3700');
    expect(html).toContain('Plant protection');
  });

  it('/about/contact — placeholder publisher and address, never invented', async () => {
    const html = await render(() => import('../app/about/contact/page'));
    expect(html).toContain('[Publisher name]');
    expect(html).toContain('[Street address]');
    expect(html).toContain('[City]');
    expect(html).toContain('Pakistan');
    expect(html).toContain('ISSN 0000-0000 (Online) · ISSN 0000-0000 (Print)');
  });

  it('/policies — links to every policy at its own URL', async () => {
    const html = await render(() => import('../app/policies/page'));
    expect(html).toContain('href="/policies/peer-review"');
    expect(html).toContain('href="/policies/fees"');
  });

  it('/policies/[slug] — renders the markdown, including the draft marker', async () => {
    const html = await render(() => import('../app/policies/[slug]/page'), params({ slug: 'fees' }));
    expect(html).toContain('Fees and funding');
    expect(html).toContain('[DRAFT — needs EiC approval]');
    expect(html).toContain('<strong>APC</strong>');
  });

  it('/policies/[slug] — a non-policy page is not served as a policy', async () => {
    await expect(render(() => import('../app/policies/[slug]/page'), params({ slug: 'aims-and-scope' }))).rejects.toThrow();
  });

  it('/policies/[slug] — unknown slug is a 404', async () => {
    await expect(render(() => import('../app/policies/[slug]/page'), params({ slug: 'nope' }))).rejects.toMatchObject({
      digest: expect.stringContaining('404'),
    });
  });

  it('/for-authors/guidelines', async () => {
    const html = await render(() => import('../app/for-authors/guidelines/page'));
    expect(html).toContain('<h2>Before you submit</h2>');
    expect(html).toContain('href="/for-authors/article-types"');
  });

  it('/for-authors/article-types — §2.4 lengths', async () => {
    const html = await render(() => import('../app/for-authors/article-types/page'));
    expect(html).toContain('4,000–7,000 words');
    expect(html).toContain('Up to 250 words');
  });

  it('/for-authors/submission-checklist', async () => {
    const html = await render(() => import('../app/for-authors/submission-checklist/page'));
    expect(html).toContain('The main manuscript contains no author names.');
  });

  it('/issues — archive grouped by year', async () => {
    const html = await render(() => import('../app/issues/page'));
    expect(html).toContain('href="/issues/1/1"');
    expect(html).toContain('2026');
  });

  it('/issues/[volume]/[number] — the issue table of contents', async () => {
    const html = await render(() => import('../app/issues/[volume]/[number]/page'), params({ volume: '1', number: '1' }));
    expect(html).toContain('Vol. 1, No. 1 (2026)');
    expect(html).toContain('href="/articles/jbi.v1i1.1"');
    expect(html).toContain('pp. 1–12');
  });

  it('/articles/[slug] — abstract, authors, DOI, licence, PDF link, declarations', async () => {
    const html = await render(() => import('../app/articles/[slug]/page'), params({ slug: 'jbi.v1i1.1' }));
    expect(html).toContain('We mapped heat tolerance loci');
    expect(html).toContain('Ayesha Malik');
    expect(html).toContain('https://doi.org/10.XXXXX/jbi.v1i1.1');
    expect(html).toContain('Creative Commons Attribution 4.0 (CC BY 4.0)');
    expect(html).toContain('href="http://files.test/jbi-public/galleys/x.pdf"');
    expect(html).toContain('None declared.');
    expect(html).not.toContain('retraction-banner');
  });

  it('/articles/[slug] — a retracted article stays online under a banner, linked to its notice', async () => {
    routes['/public/articles/jbi.v1i1.1'] = {
      ...article,
      retracted: true,
      retracted_at: '2026-10-01T00:00:00Z',
      notices: [{ slug: 'jbi.v1i1.1.r', kind: 'retraction', title: 'Retraction: Heat tolerance loci', doi: '10.XXXXX/jbi.v1i1.1.r', published_at: '2026-10-01T00:00:00Z' }],
    };
    const html = await render(() => import('../app/articles/[slug]/page'), params({ slug: 'jbi.v1i1.1' }));
    expect(html).toContain('data-testid="retraction-banner"');
    expect(html).toContain('href="/articles/jbi.v1i1.1.r"');
    expect(html).toContain('We mapped heat tolerance loci'); // the original text is still there
  });

  it('/search — form without a query, results with one', async () => {
    const empty = await render(() => import('../app/search/page'), search({}));
    expect(empty).toContain('role="search"');
    expect(empty).not.toContain('result');
    const html = await render(() => import('../app/search/page'), search({ q: 'wheat' }));
    expect(html).toContain('1 result for “wheat”');
    expect(html).toContain('Heat tolerance loci in wheat');
  });
});
