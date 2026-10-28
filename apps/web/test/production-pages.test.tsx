import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ toString: () => 'agriome_session=x' }) }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh() {}, push() {} }),
}));

const me = { id: 'u1', email: 'x@example.org', given_name: 'Ed', family_name: 'Itor', orcid: null, email_verified: true, mfa_enabled: true, mfa_verified: true, mfa_required: true, roles: [{ role: 'editor_in_chief', section_id: null }] };
const id = '44444444-4444-4444-8444-444444444444';

const view = {
  id,
  reference: 'AGR-2026-0007',
  title: 'Root architecture under drought',
  stage: 'proofreading',
  article_type: 'research_article',
  authors: [{ given_name: 'Sana', family_name: 'Mirza', affiliation: 'UAF', orcid: '0000-0002-1825-0097', is_corresponding: true }],
  article: { id: 'art1', doi: '10.XXXXX/agriome.v1i2.3', slug: 'agriome.v1i2.3', galley_url: null, published_at: null, issue: { id: 'i1', volume: 1, number: 2, year: 2026, status: 'in_preparation' } },
  rounds: [
    { id: 'r1', stage: 'copyediting', version: 1, file: { id: 'f1', name: 'ce1.docx' }, uploaded_at: '2026-10-01T00:00:00Z', uploader: 'Cope Editor', note: null, author_response: 'approved', author_comment: null, editor_signed_off_at: null },
    { id: 'r2', stage: 'proofreading', version: 1, file: { id: 'f2', name: 'proof1.pdf' }, uploaded_at: '2026-10-05T00:00:00Z', uploader: 'Lay Out', note: null, author_response: 'approved', author_comment: null, editor_signed_off_at: null },
  ],
  publishable: { ok: false, failed: ['galley'], reasons: ['There is no galley PDF.'] },
};

const routes: Record<string, unknown> = {
  '/auth/me': me,
  '/production': [{ id, reference: 'AGR-2026-0007', title: 'Root architecture under drought', stage: 'proofreading', accepted_at: '2026-09-01T00:00:00Z', section_title: 'Crop physiology', doi: null, has_galley: false, published_at: null, volume: null, issue: null, latest: { stage: 'proofreading', version: 1, author_response: 'approved', editor_signed_off_at: null } }],
  [`/production/submissions/${id}`]: view,
  '/production/articles/art1/deposits': [
    { target: 'crossref', status: 'succeeded', batch_id: 'agriome-b1', receipt_id: null, attempts: 1, message: 'Successfully added', submitted_at: '2026-10-06T00:00:00Z', confirmed_at: '2026-10-06T01:00:00Z', doi_resolved_at: null },
  ],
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

describe('production pages', () => {
  it('worklist shows the next step', async () => {
    const Page = (await import('../app/production/page')).default;
    const html = renderToStaticMarkup(await Page());
    expect(html).toContain('Proof approved by the author — editor sign-off');
  });

  it('detail shows versions, the next action and the publish gate result', async () => {
    const Page = (await import('../app/production/[id]/page')).default;
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ id }) }));
    expect(html).toContain('Sign off proof version 1');
    expect(html).toContain('There is no galley PDF.');
    expect(html).toContain('proof1.pdf');
    expect(html).toContain('DOI 10.XXXXX/agriome.v1i2.3');
  });

  it('detail shows each deposit’s status and the actions left', async () => {
    const Page = (await import('../app/production/[id]/page')).default;
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ id }) }));
    expect(html).toContain('Batch agriome-b1');
    expect(html).toContain('DOI does not resolve yet');
    expect(html).toContain('Deposit for preservation');
    expect(html).toContain('Deposit with Crossref again');
  });

  it('shows no deposits to a production role that may not make them', async () => {
    const saved = routes['/production/articles/art1/deposits'];
    delete routes['/production/articles/art1/deposits'];
    const Page = (await import('../app/production/[id]/page')).default;
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ id }) }));
    routes['/production/articles/art1/deposits'] = saved;
    expect(html).not.toContain('Deposit with Crossref');
  });
});
