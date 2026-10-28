import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Render smoke tests for the admin portal pages: each server component is
// rendered with the api answered from fixtures. Access control is the api's
// job (tested there); these catch rendering errors and check key content.

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ toString: () => 'agriome_session=x' }) }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh() {}, push() {} }),
}));

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'nadia@example.org',
  given_name: 'Nadia',
  family_name: 'Hussain',
  affiliation: 'CIMMYT',
  country: 'MX',
  orcid: '0000-0002-1825-0097',
  degrees: 'PhD',
  reviewing_interests: ['maize'],
  is_active: true,
  suspended_at: null,
  suspended_reason: null,
  merged_into_id: null,
  board_listed_at: '2026-10-01T00:00:00Z',
  email_verified_at: '2026-10-01T00:00:00Z',
  mfa_enabled_at: null,
  created_at: '2026-09-01T00:00:00Z',
  roles: [{ role: 'reviewer', section_id: null }],
  sessions: [],
};

const editorSubmission = {
  id: '22222222-2222-4222-8222-222222222222',
  reference: 'AGR-2026-0001',
  stage: 'under_review',
  section: { id: 1, title: 'Crop genetics and genomics' },
  article_type: 'research_article',
  title: 'Heat tolerance loci',
  abstract: 'Abstract.',
  keywords: ['wheat'],
  current_round: 1,
  submitted_at: '2026-09-01T00:00:00Z',
  is_in_house: false,
  similarity: { total: 8, max_source: 2, checked_at: '2026-09-02T00:00:00Z' },
  contributors: [],
  declarations: {},
  files: [],
  rounds: [],
  assignments: [],
  decisions: [{ round_number: 1, decision: 'send_to_review', letter_to_author: '', internal_note: null, decided_at: '2026-09-02T00:00:00Z', decided_by: 'Ed Itor' }],
  audit: [{ occurred_at: '2026-09-01T00:00:00Z', action: 'submission.submitted', actor_role: 'author', actor: 'Ayesha Malik', payload: {} }],
  templates: { desk_reject: '', decisions: {} },
  frozen: true,
  frozen_reason: 'Under investigation',
  publication_blocked: false,
  misconduct_flagged: false,
  misconduct_note: null,
};

const routes: Record<string, unknown> = {
  '/admin/users': [{ ...user, roles: [{ role: 'reviewer', section_id: null }] }],
  [`/admin/users/${user.id}`]: user,
  [`/admin/users/${user.id}/activity`]: [{ id: '1', occurred_at: '2026-10-01T00:00:00Z', action: 'auth.login', actor: 'Nadia Hussain', subject_type: 'user', subject_id: user.id, payload: {} }],
  '/sections': [{ id: 1, slug: 'crop-genetics-genomics', title: 'Crop genetics and genomics', abbreviation: 'GEN', scope: 'GWAS', accepts_submissions: true }],
  '/admin/submissions': [{ id: editorSubmission.id, reference: 'AGR-2026-0001', title: 'Heat tolerance loci', stage: 'under_review', section_title: 'Crop genetics and genomics', submitter: 'Ayesha Malik', handling_editor: null, created_at: '2026-09-01T00:00:00Z', frozen_at: '2026-10-01T00:00:00Z', publication_blocked_at: null, misconduct_flagged_at: null }],
  [`/admin/submissions/${editorSubmission.id}`]: editorSubmission,
  '/admin/articles': [{ id: 'a1', kind: 'article', title: 'Heat tolerance loci', doi: '10.XXXXX/agriome.v1i1.1', slug: 'agriome.v1i1.1', published_at: '2026-10-01T00:00:00Z', retracted_at: '2026-10-10T00:00:00Z', concern_at: null, reference: 'AGR-2026-0001', stage: 'published', volume: 1, issue: 1, deposits: { crossref: 'failed' } }],
  '/admin/compliance': {
    summary: { pass: 1, fail: 1, manual: 1 },
    checks: [
      { key: 'issn', source: 'HEC and DOAJ', requirement: 'ISSN, both print and online, displayed separately', state: 'fail', reason: 'Placeholder or invalid ISSN (online "0000-0000", print "0000-0000").' },
      { key: 'https', source: 'DOAJ', requirement: 'HTTPS, with HTTP redirecting to it', state: 'pass', reason: 'The site is served at https://agriome.org.' },
      { key: 'legal_owner', source: 'HEC', requirement: 'Owned by a registered non-profit society', state: 'manual', reason: 'Outside the system.' },
    ],
    articles: [{ id: 'a1', doi: '10.XXXXX/agriome.v1i1.1', title: 'Heat tolerance loci', published_at: '2026-10-01T00:00:00Z', crossref: 'succeeded', doi_resolves: false, preservation: null, doaj: null, open_alerts: ['preservation_missing: No preservation receipt 15 days after publication.'] }],
  },
  '/admin/issues': [{ id: '33333333-3333-4333-8333-333333333333', volume: 1, number: 1, year: 2026, title: null, status: 'in_preparation', scheduled_for: '2026-12-31', published_at: null, articles: 4, research_articles: 4 }],
  '/admin/issues/33333333-3333-4333-8333-333333333333': {
    id: '33333333-3333-4333-8333-333333333333', volume: 1, number: 1, year: 2026, title: null, status: 'in_preparation', scheduled_for: '2026-12-31', doi: null, minimum_research_articles: 5,
    articles: [{ id: 'a1', title: 'Heat tolerance loci', doi: '10.XXXXX/agriome.v1i1.1', first_page: 1, last_page: 10, article_type: 'research_article', reference: 'AGR-2026-0001', stage: 'scheduled', published_at: null, has_galley: true }],
    candidates: [{ id: 'a2', title: 'Salinity', reference: 'AGR-2026-0002', article_type: 'review', stage: 'accepted', doi: null }],
  },
  '/admin/config': {
    sections: [{ id: 1, slug: 'crop-genetics-genomics', title: 'Crop genetics and genomics', abbreviation: 'GEN', scope: 'GWAS', accepts_submissions: true, sort_order: 1 }],
    article_types: [{ article_type: 'research_article', label: 'Research article', min_words: 4000, max_words: 7000, abstract_words: 250, notes: null }],
    review_form: [{ field: 'originality', label: 'Originality', help_text: 'Is it new?' }],
    settings: [{ key: 'similarity_total_max', kind: 'number', label: 'Similarity: total must be below (%)', min: 1, max: 100, value: 19 }],
    templates: [{ key: 'review_invitation', kind: 'email', description: 'Invites a reviewer.', variables: ['given_name'], subject: 'Invitation', body: 'Dear {{given_name}}', overridden: false, updated_at: null }],
    pages: [{ slug: 'fees', kind: 'policy', title: 'Fees and funding', body_markdown: 'No fees.', updated_at: '2026-10-01T00:00:00Z' }],
  },
  '/admin/audit': [{ id: '9', occurred_at: '2026-10-01T00:00:00Z', actor: 'Jo Manager', actor_role: 'journal_manager', action: 'admin.user_suspended', subject_type: 'user', subject_id: user.id, payload: { justification: 'Spam account.' }, ip_address: '127.0.0.1' }],
};

beforeEach(() => {
  vi.stubEnv('API_URL', 'http://api.test');
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://web.test');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string) => {
      const url = new URL(String(input));
      const body = routes[url.pathname];
      return body === undefined ? new Response('missing', { status: 404 }) : Response.json(body);
    }),
  );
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
const params = (o: object) => ({ params: Promise.resolve(o) });

describe('admin pages render', () => {
  it('home', async () => {
    expect(await render(() => import('../app/admin/page'))).toContain('Every action here asks for a justification');
  });

  it('users list and detail', async () => {
    expect(await render(() => import('../app/admin/users/page'), sp())).toContain('Hussain, Nadia');
    const html = await render(() => import('../app/admin/users/[id]/page'), params({ id: user.id }));
    expect(html).toContain('listed on the editorial board');
    expect(html).toContain('auth.login');
  });

  it('submissions list and detail, showing the freeze', async () => {
    expect(await render(() => import('../app/admin/submissions/page'), sp())).toContain('frozen');
    const html = await render(() => import('../app/admin/submissions/[id]/page'), params({ id: editorSubmission.id }));
    expect(html).toContain('Frozen: Under investigation');
    expect(html).toContain('Unfreeze');
  });

  it('published articles', async () => {
    const articles = await render(() => import('../app/admin/articles/page'), sp());
    expect(articles).toContain('retracted');
    expect(articles).toContain('Crossref: Failed');
    expect(articles).toContain('Re-trigger a deposit');
    expect(articles).toContain('doaj-export.json');
  });

  it('issues list and detail, warning when short', async () => {
    expect(await render(() => import('../app/admin/issues/page'))).toContain('Vol. 1, No. 1 (2026)');
    const html = await render(() => import('../app/admin/issues/[id]/page'), params({ id: '33333333-3333-4333-8333-333333333333' }));
    expect(html).toContain('fewer than 5 research articles');
    expect(html).toContain('Publish with fewer than the minimum research articles');
  });

  it.each(['settings', 'sections', 'article-types', 'review-form', 'templates', 'pages'])('configuration tab %s', async (tab) => {
    const html = await render(() => import('../app/admin/config/page'), sp({ tab }));
    expect(html).toContain('Configuration');
  });

  it('compliance: every checkpoint with its state and reason, and deposits per article', async () => {
    const html = await render(() => import('../app/admin/compliance/page'));
    expect(html).toContain('1 pass · 1 fail · 1 checked by hand');
    expect(html).toContain('ISSN, both print and online, displayed separately');
    expect(html).toContain('>Fail<');
    expect(html).toContain('>Pass<');
    expect(html).toContain('>Manual<');
    expect(html).toContain('DOI does not resolve yet');
    expect(html).toContain('No preservation receipt 15 days after publication.');
  });

  it('audit log with CSV export link', async () => {
    const html = await render(() => import('../app/admin/audit/page'), sp({ q: 'spam' }));
    expect(html).toContain('admin.user_suspended');
    expect(html).toContain('/api/admin/audit/export.csv?q=spam');
  });
});
