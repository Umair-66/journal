import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicArticle, SiteInfo } from '@jbi/shared';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ toString: () => '' }) }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh() {}, push() {} }),
}));

// Phase 1R.4: the prototype's pages, rendered server-side as crawlers see
// them, with the values that come from settings.

const JBI_HERE = { slug: 'jbi', name: 'Journal of Bioscience Integration', short_code: 'JBI', status: 'active' as const, article_url: 'http://localhost:3000/articles/{slug}' };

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
  policies: [{ slug: 'open-access', title: 'Open access and subscription' }],
  sections: [
    { id: 1, slug: 'agricultural-plant-sciences', title: 'Agricultural and Plant Sciences', scope: 'x', subtopics: ['Crop physiology, growth, development, and productivity', 'Sustainable agriculture and agricultural biotechnology'] },
    { id: 8, slug: 'public-health-surveillance', title: 'Public Health and Environmental Surveillance', scope: 'y', subtopics: ['Wastewater-based epidemiology'] },
  ],
  submissions_open: true,
  show_fees_page: true,
  site_notice: '',
  publication_frequency: '[Publication frequency — to be confirmed]',
  publishing_model: 'tbc',
  fees_status: 'tbc',
};

const md = (slug: string, kind: string, title: string, body_markdown: string) => ({ slug, kind, title, body_markdown, updated_at: '2026-10-31T00:00:00Z' });

let routes: Record<string, unknown>;
beforeEach(() => {
  routes = {
    '/public/site': site,
    '/public/pages/about': md('about', 'page', 'About the journal', '## Overview\n\nThe **Journal of Bioscience Integration (JBI)** is international.'),
    '/public/pages/aims-and-scope': md('aims-and-scope', 'page', 'Aims and scope', 'JBI aims to publish.\n\n<!-- subject-areas -->\n\nResearch outside these categories may be considered.'),
    '/public/pages/indexing': md('indexing', 'page', 'Indexing and abstracting', 'JBI pursues indexing.\n\nThe journal does not claim indexing in Scopus.'),
    '/public/pages/privacy': md('privacy', 'page', 'Privacy policy', '## Data we collect\n\nAccount details.'),
    '/public/pages/terms': md('terms', 'page', 'Terms of use', '## Permitted use\n\nRead and cite.'),
    '/public/pages/accessibility': md('accessibility', 'page', 'Accessibility', '## Standards we follow\n\n- Meaningful link text'),
    '/public/pages/fees': md('fees', 'policy', 'Publication fees', 'No fee policy is advertised until confirmed.\n\n## Waivers and financial assistance\n\nSeparate from editorial decisions.'),
    '/public/pages/open-access': md('open-access', 'policy', 'Open access and subscription', 'JBI’s publishing model must be confirmed.\n\n## Publishing options\n\nSubscription, open access, or both.'),
    '/public/article-types': [
      { article_type: 'research_article', label: 'Original Research Article', min_words: 4000, max_words: 7000, abstract_words: 250, notes: 'Reports of original research.' },
      { article_type: 'case_report', label: 'Case Report and Case Series', min_words: null, max_words: null, abstract_words: 150, notes: 'Subject to appropriate consent.' },
    ],
    '/auth/me': null,
  };
  vi.stubEnv('API_URL', 'http://api.test');
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://web.test');
  vi.stubGlobal('fetch', vi.fn(async (input: URL | string) => {
    const body = routes[new URL(String(input)).pathname];
    return body === undefined || body === null ? new Response('missing', { status: 404 }) : Response.json(body);
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function render(load: () => Promise<{ default: (props: never) => Promise<React.ReactElement> | React.ReactElement }>, props: object = {}) {
  const Page = (await load()).default as (p: object) => Promise<React.ReactElement>;
  return renderToStaticMarkup(await Page(props));
}
const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

describe('the prototype’s pages', () => {
  it('/about — his text, then the journal information, "To be confirmed" for every placeholder', async () => {
    const html = await render(() => import('../app/about/page'));
    expect(html).toContain('<strong>Journal of Bioscience Integration (JBI)</strong>');
    expect(html).toContain('Journal information');
    expect(html).toContain('<th scope="row" class="py-2 pr-4 text-left font-semibold">Abbreviation</th><td class="py-2">JBI</td>');
    expect(html).not.toContain('[Publisher name]');
    expect(html).not.toContain('0000-0000');
    expect(html.match(/To be confirmed/g)!.length).toBe(5); // publisher, two ISSNs, frequency, model
  });

  it('/about — real values once they are set', async () => {
    routes['/public/site'] = { ...site, publisher_name: 'A Registered Society', publishing_model: 'open_access' };
    const html = await render(() => import('../app/about/page'));
    expect(html).toContain('A Registered Society');
    expect(html).toContain('Open access');
  });

  it('/about/aims-and-scope — the nine areas with sub-topics, between the two parts of the text', async () => {
    const html = await render(() => import('../app/about/aims-and-scope/page'));
    expect(html).toContain('Subject areas');
    expect(html).toContain('<li>Wastewater-based epidemiology</li>');
    expect(html).not.toContain('subject-areas --');
    const at = (s: string) => html.indexOf(s);
    expect(at('JBI aims to publish.')).toBeLessThan(at('Agricultural and Plant Sciences'));
    expect(at('Public Health and Environmental Surveillance')).toBeLessThan(at('Research outside these categories'));
  });

  it('/about/indexing — ISSN pending until a real one is entered', async () => {
    let html = await render(() => import('../app/about/indexing/page'));
    expect(html).toContain('data-testid="issn-status">Pending<');
    expect(html).toContain('Not yet eligible');
    expect(html).toContain('role="note"');
    routes['/public/site'] = { ...site, issn_online: '2049-3630' };
    html = await render(() => import('../app/about/indexing/page'));
    expect(html).toContain('data-testid="issn-status">Registered: 2049-3630<');
  });

  it('/privacy, /terms and /accessibility', async () => {
    expect(await render(() => import('../app/privacy/page'))).toContain('Data we collect');
    expect(await render(() => import('../app/terms/page'))).toContain('Permitted use');
    expect(await render(() => import('../app/accessibility/page'))).toContain('Meaningful link text');
  });

  it('/for-authors/article-types — the prototype’s lead, descriptions and note; no limit reads "To be confirmed"', async () => {
    const html = await render(() => import('../app/for-authors/article-types/page'));
    expect(html).toContain('JBI considers the following manuscript categories.');
    expect(html).toContain('Case Report and Case Series');
    expect(html).toContain('Subject to appropriate consent.');
    expect(html).toContain('4,000–7,000 words');
    expect(html).toContain('To be confirmed');
    expect(html).toContain('Only manuscript categories supported by appropriate editorial expertise');
  });
});

describe('policy pages that read settings', () => {
  it('fees — every charge "To be confirmed" while fees_status is tbc, after the opening line', async () => {
    const html = await render(() => import('../app/policies/[slug]/page'), params('fees'));
    expect(html.match(/<td class="py-2">To be confirmed<\/td>/g)).toHaveLength(6);
    expect(html).toContain('The publisher has not yet confirmed any charges.');
    expect(html.indexOf('No fee policy is advertised')).toBeLessThan(html.indexOf('Current status'));
    expect(html.indexOf('Current status')).toBeLessThan(html.indexOf('Waivers and financial assistance'));
    expect(html).not.toContain('operating costs');
  });

  it('fees — none, or an APC, as set; and the funding source once stated', async () => {
    routes['/public/site'] = { ...site, fees_status: 'none', funding_source: 'the Society’s members' };
    let html = await render(() => import('../app/policies/[slug]/page'), params('fees'));
    expect(html.match(/<td class="py-2">None<\/td>/g)).toHaveLength(6);
    expect(html).toContain('The journal’s operating costs are funded by the Society’s members.');
    routes['/public/site'] = { ...site, fees_status: 'apc' };
    html = await render(() => import('../app/policies/[slug]/page'), params('fees'));
    expect(html).toContain('<td class="py-2">Applies</td>');
    expect(html.match(/To be confirmed/g)).toHaveLength(5);
  });

  it('open access — states the current publishing model', async () => {
    let html = await render(() => import('../app/policies/[slug]/page'), params('open-access'));
    expect(html).toContain('data-testid="publishing-model">Current publishing model: <strong>To be confirmed</strong>');
    routes['/public/site'] = { ...site, publishing_model: 'hybrid' };
    html = await render(() => import('../app/policies/[slug]/page'), params('open-access'));
    expect(html).toContain('<strong>Subscription, with an open-access option</strong>');
  });
});

describe('licence and footer (R4, R5)', () => {
  const article: PublicArticle = {
    slug: 'jbi.v1i2.3',
    kind: 'article',
    title: 'Heat tolerance loci in wheat',
    authors: [{ given_name: 'Ayesha', family_name: 'Malik', affiliation: 'UAF', orcid: '0000-0002-1825-0097', is_corresponding: true }],
    doi: '10.XXXXX/jbi.v1i2.3',
    published_at: '2026-09-01T00:00:00Z',
    section: 'Agricultural and Plant Sciences',
    article_type: 'research_article',
    volume: 1,
    issue: 2,
    first_page: 11,
    last_page: 24,
    retracted: false,
    abstract: 'We mapped heat tolerance loci.',
    notice_text: null,
    keywords: ['wheat'],
    licence: '',
    year: 2026,
    received_at: null,
    accepted_at: null,
    galley_url: null,
    declarations: null,
    retracted_at: null,
    concern_at: null,
    notices: [],
    concerns: null,
  };

  it('shows the licence only when one is set', async () => {
    routes['/public/articles/jbi.v1i2.3'] = article;
    let html = await render(() => import('../app/articles/[slug]/page'), params('jbi.v1i2.3'));
    expect(html).not.toContain('data-testid="licence"');
    routes['/public/articles/jbi.v1i2.3'] = { ...article, licence: 'CC BY 4.0' };
    html = await render(() => import('../app/articles/[slug]/page'), params('jbi.v1i2.3'));
    expect(html).toContain('Creative Commons Attribution 4.0 (CC BY 4.0)');
  });

  it('the footer states the publishing model, makes no licence or fee claim, and links the new pages', async () => {
    const { SiteFooter } = await import('../components/site-chrome');
    const html = renderToStaticMarkup(SiteFooter({ site, journal: JBI_HERE }));
    expect(html).toContain('Publishing model: To be confirmed. The licence of each article is shown on its');
    expect(html).not.toContain('CC BY');
    expect(html).not.toContain('No fees');
    for (const href of ['/about', '/about/indexing', '/privacy', '/terms', '/accessibility']) expect(html).toContain(`href="${href}"`);
  });

  it('the masthead carries the emblem and the name', async () => {
    const { SiteHeader } = await import('../components/site-chrome');
    const html = renderToStaticMarkup(SiteHeader({ me: null, site, journal: JBI_HERE }));
    expect(html).toContain('src="/brand/jbi-emblem-white.svg"');
    expect(html).toContain('Bioscience Integration');
    expect(html).toContain('(JBI)');
  });
});
