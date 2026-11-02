import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicArticle, SiteInfo } from '@jbi/shared';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ toString: () => '' }) }));
vi.mock('next/font/google', () => ({ Literata: () => ({ variable: 'font-a' }), IBM_Plex_Sans: () => ({ variable: 'font-b' }) }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh() {}, push() {} }),
}));

// Phase 1R.4 public features, rendered server-side as crawlers see them.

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
  policies: [{ slug: 'peer-review', title: 'Peer review policy' }],
  sections: [],
  submissions_open: true,
  show_fees_page: true,
  site_notice: 'Maintenance on Sunday 2 November.',
};

const article: PublicArticle = {
  slug: 'jbi.v1i2.3',
  kind: 'article',
  title: 'Heat tolerance loci in wheat',
  authors: [{ given_name: 'Ayesha', family_name: 'Malik', affiliation: 'UAF', orcid: '0000-0002-1825-0097', is_corresponding: true }],
  doi: '10.XXXXX/jbi.v1i2.3',
  published_at: '2026-09-01T00:00:00Z',
  section: 'Crop genetics and genomics',
  article_type: 'research_article',
  volume: 1,
  issue: 2,
  first_page: 11,
  last_page: 24,
  retracted: false,
  abstract: 'We mapped heat tolerance loci.',
  notice_text: null,
  keywords: ['wheat'],
  licence: 'CC BY 4.0',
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

let routes: Record<string, unknown>;

beforeEach(() => {
  routes = {
    '/public/site': site,
    '/public/journal': { slug: 'jbi', name: 'Journal of Bioscience Integration', short_code: 'JBI', status: 'active', article_url: 'http://web.test/articles/{slug}' },
    '/public/articles/jbi.v1i2.3': article,
    '/public/announcements': [{ id: 'n1', title: 'Call for papers', body_markdown: 'Submit by **March**.', published_on: '2026-10-01' }],
    '/public/board-members': [
      { role_group: 'Associate Editor', name: 'Dr Second', degrees: null, affiliation: 'NIAB', country: '', orcid: null, expertise: '', bio: '', profile_url: '', photo_url: null },
      { role_group: 'Editor-in-Chief', name: 'Dr First', degrees: 'PhD', affiliation: 'CUHK', country: 'China', orcid: null, expertise: 'Genomics', bio: '', profile_url: 'https://example.org/first', photo_url: 'http://files.test/jbi-public/board/a.png' },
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

describe('Phase 1R public pages', () => {
  it('article page: cite in APA and BibTeX, with a RIS download; no placeholder ISSN cited', async () => {
    const Page = (await import('../app/articles/[slug]/page')).default;
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ slug: 'jbi.v1i2.3' }) }));
    expect(html).toContain('Cite this article');
    expect(html).toContain('Malik, A. (2026). Heat tolerance loci in wheat.');
    expect(html).toContain('1(2), 11–24. https://doi.org/10.XXXXX/jbi.v1i2.3');
    expect(html).toContain('@article{malik2026heat');
    expect(html).toContain('data:application/x-research-info-systems');
    expect(html).not.toContain('SN  - 0000-0000');
    expect(html).not.toContain('issn = {0000-0000}');
  });

  it('board: grouped by role in the prototype order, with photo and profile link', async () => {
    const Page = (await import('../app/about/editorial-board/page')).default;
    const html = renderToStaticMarkup(await Page());
    expect(html.indexOf('Editor-in-Chief')).toBeLessThan(html.indexOf('Associate Editor'));
    expect(html).toContain('alt="Photograph of Dr First"');
    expect(html).toContain('href="https://example.org/first"');
  });

  it('announcements page renders the markdown safely', async () => {
    const Page = (await import('../app/announcements/page')).default;
    const html = renderToStaticMarkup(await Page());
    expect(html).toContain('Journal updates');
    expect(html).toContain('<strong>March</strong>');
  });

  it('contact page has the form, with the honeypot hidden', async () => {
    const Page = (await import('../app/about/contact/page')).default;
    const html = renderToStaticMarkup(await Page());
    expect(html).toContain('Write to the editorial office');
    expect(html).toContain('name="message"');
    expect(html).toMatch(/aria-hidden="true" class="hidden"/);
  });

  it('layout shows the site notice; the header hides "Submit" when submissions are closed', async () => {
    const Layout = (await import('../app/layout')).default;
    let html = renderToStaticMarkup(await Layout({ children: null }));
    expect(html).toContain('Maintenance on Sunday 2 November.');
    expect(html).toContain('href="/submit"');
    expect(html).toContain('href="/announcements"');
    routes['/public/site'] = { ...site, submissions_open: false, site_notice: '' };
    html = renderToStaticMarkup(await Layout({ children: null }));
    expect(html).not.toContain('href="/submit"');
    expect(html).not.toContain('data-testid="site-notice"');
  });
});
