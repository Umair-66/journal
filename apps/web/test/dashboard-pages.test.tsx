import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ toString: () => 'agriome_session=x' }) }));

const me = {
  id: 'u1', email: 'x@example.org', given_name: 'Sana', family_name: 'Mirza', orcid: null, email_verified: true,
  mfa_enabled: true, mfa_verified: true, mfa_required: true,
  roles: [{ role: 'author', section_id: null }, { role: 'reviewer', section_id: null }, { role: 'editor_in_chief', section_id: null }],
};

const routes: Record<string, unknown> = {
  '/auth/me': me,
  '/journal/roles': ['author', 'reviewer', 'editor_in_chief'],
  '/journal/dashboard/author': {
    role: 'author',
    submissions: [{ id: 's1', reference: 'AGR-2026-0001', title: 'Heat loci', stage: 'revision_requested' }],
    needs_action: [{ id: 's1', reference: 'AGR-2026-0001', title: 'Heat loci', stage: 'revision_requested' }],
    counts: { revision_requested: 1 },
  },
  '/journal/dashboard/reviewer': {
    role: 'reviewer',
    open: [{ id: 'a1', status: 'overdue', round_number: 1, response_due: '2026-10-01T00:00:00Z', review_due: '2026-10-20T00:00:00Z', completed_at: null, title: 'Salinity' }],
    completed: [],
    counts: { invited: 0, in_hand: 1, overdue: 1, completed: 0 },
  },
  '/journal/dashboard/editor_in_chief': {
    role: 'editor_in_chief',
    stage_counts: [{ section: 'Plant protection', stage: 'submitted', n: 2 }],
    totals: { submitted: 2 },
    attention: [{ id: 's2', reference: 'AGR-2026-0002', title: 'Rust resistance', stage: 'submitted', section: 'Plant protection', reports: 0, open_reviews: 0, overdue: 0, reason: 'Awaiting screening' }],
    upcoming_issues: [{ id: 'i1', volume: 1, number: 2, year: 2026, status: 'in_preparation', scheduled_for: '2026-12-31', research_articles: 3 }],
    minimum_research_articles: 5,
    in_house: { year: 2026, accepted: 10, in_house: 1, cap_percent: 10 },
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

async function render(role: string) {
  const Page = (await import('../app/journal/[role]/page')).default;
  return renderToStaticMarkup(await Page({ params: Promise.resolve({ role }) }));
}

describe('role dashboards', () => {
  it('author: what needs action, and every submission', async () => {
    const html = await render('author');
    expect(html).toContain('Revise and resubmit');
    expect(html).toContain('AGR-2026-0001');
  });

  it('reviewer: reviews in hand with due dates, overdue flagged', async () => {
    const html = await render('reviewer');
    expect(html).toContain('Overdue: 1');
    expect(html).toContain('href="/reviews/a1"');
  });

  it('editor-in-chief: attention list, stage counts, short issue, in-house share', async () => {
    const html = await render('editor_in_chief');
    expect(html).toContain('Awaiting screening');
    expect(html).toContain('Plant protection');
    expect(html).toContain('3 of 5');
    expect(html).toContain('1 of 10 accepted articles are in-house');
  });

  it('shows a role switcher to a user with several roles', async () => {
    const html = await render('author');
    expect(html).toContain('View as:');
    expect(html).toContain('href="/journal/reviewer"');
    expect(html).toContain('href="/journal/editor_in_chief"');
    expect(html).toContain('aria-current="page"');
  });

  it('answers 404 for an unknown dashboard', async () => {
    await expect(render('nonsense')).rejects.toMatchObject({ digest: expect.stringContaining('404') });
  });
});
