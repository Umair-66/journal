import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Phase 1R.5 admin pages: board, announcements, contact inbox, site
// switches, manual entry and suspension on the articles page.

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ toString: () => 'agriome_session=x' }) }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh() {}, push() {} }),
}));

const routes: Record<string, unknown> = {
  '/admin/board': [
    { id: 'b1', role_group: 'Editor-in-Chief', name: 'Dr Shown Chief', degrees: 'PhD', affiliation: 'CUHK', country: 'China', orcid: '0000-0002-1825-0097', expertise: '', bio: '', profile_url: '', photo_url: null, ord: 1, visible: true },
    { id: 'b2', role_group: 'Associate Editor', name: 'Dr Hidden Associate', degrees: null, affiliation: '', country: '', orcid: null, expertise: '', bio: '', profile_url: '', photo_url: null, ord: 2, visible: false },
  ],
  '/admin/announcements': [{ id: 'n1', title: 'Call for papers', body_markdown: 'Submit by **March**.', published_on: '2026-10-01', visible: true }],
  '/admin/messages': [{ id: 'm1', name: 'Reader', email: 'r@example.org', topic: 'Access', message: 'How do I read issue 1?', handled: false, handled_at: null, handled_by: null, created_at: '2026-10-01T00:00:00Z' }],
  '/admin/articles': [
    { id: 'a1', kind: 'article', title: 'Typed-in back issue', doi: null, slug: 'pending-x', published_at: null, retracted_at: null, concern_at: null, reference: 'AGR-2026-0100', stage: 'scheduled', volume: null, issue: null, deposits: {}, suspended_at: null, suspended_reason: null, entered_manually: true, has_galley: false },
    { id: 'a2', kind: 'article', title: 'Suspended article', doi: '10.XXXXX/agriome.v1i1.2', slug: 'agriome.v1i1.2', published_at: '2026-09-01T00:00:00Z', retracted_at: null, concern_at: null, reference: 'AGR-2026-0002', stage: 'published', volume: 1, issue: 1, deposits: {}, suspended_at: '2026-10-01T00:00:00Z', suspended_reason: 'x', entered_manually: false, has_galley: true },
  ],
  '/sections': [{ id: 1, slug: 's', title: 'Crop genetics and genomics', abbreviation: 'GEN', scope: 'GWAS', accepts_submissions: true, subtopics: [] }],
  '/admin/config': {
    sections: [], article_types: [], review_form: [], templates: [], pages: [],
    settings: [
      { key: 'issn_online', kind: 'issn', label: 'ISSN (online)', value: '0000-0000' },
      { key: 'submissions_open', kind: 'flag', label: 'Accept new submissions', group: 'site', value: true },
      { key: 'review_model', kind: 'choice', label: 'Review model', options: ['double_blind', 'single_anonymised'], group: 'site', value: 'double_blind' },
    ],
  },
};

beforeEach(() => {
  vi.stubEnv('API_URL', 'http://api.test');
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://web.test');
  vi.stubGlobal('fetch', vi.fn(async (input: URL | string) => {
    const body = routes[new URL(String(input)).pathname];
    return body === undefined ? new Response('missing', { status: 404 }) : Response.json(body);
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function render(load: () => Promise<{ default: unknown }>, props: object = {}) {
  const Page = (await load()).default as (p: object) => Promise<React.ReactElement>;
  return renderToStaticMarkup(await Page(props));
}
const sp = (o: object = {}) => ({ searchParams: Promise.resolve(o) });

describe('Phase 1R admin pages', () => {
  it('board: hidden members are marked, and showing one asks for consent', async () => {
    const html = await render(() => import('../app/admin/board/page'));
    expect(html).toContain('Dr Shown Chief, PhD');
    expect(html).toContain('hidden');
    expect(html).toContain('Show on the board');
    expect(html).toContain('Move down');
  });

  it('announcements and messages', async () => {
    expect(await render(() => import('../app/admin/announcements/page'))).toContain('Call for papers');
    const html = await render(() => import('../app/admin/messages/page'), sp());
    expect(html).toContain('How do I read issue 1?');
    expect(html).toContain('Mark handled');
  });

  it('settings: the site switches come first', async () => {
    const html = await render(() => import('../app/admin/config/page'), sp());
    expect(html.indexOf('Accept new submissions')).toBeLessThan(html.indexOf('ISSN (online)'));
    expect(html).toContain('Review model');
  });

  it('articles: manual entry, its next steps, and suspension', async () => {
    const html = await render(() => import('../app/admin/articles/page'), sp());
    expect(html).toContain('Enter an article by hand');
    expect(html).toContain('entered by hand');
    expect(html).toContain('Place it in an issue to mint its DOI.');
    expect(html).toContain('Upload the PDF');
    expect(html).toContain('suspended');
    expect(html).toContain('Reinstate');
  });
});
