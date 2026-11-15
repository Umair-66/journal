import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ toString: () => 'jbi_session=x' }) }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh() {}, push() {} }),
}));

// Phase 1R.3 pages: what authors, editors and reviewers now see.

const id = '55555555-5555-4555-8555-555555555555';
const me = {
  id: 'u1', email: 'a@example.org', given_name: 'Ayesha', family_name: 'Malik', orcid: null, email_verified: true,
  mfa_enabled: true, mfa_verified: true, mfa_required: false, roles: [{ role: 'author', section_id: null }],
  title: 'Dr', expertise: 'Wheat rust', reviewing_interests: ['rust'], wants_review: true, wants_alerts: false,
};

const author = {
  id, reference: 'JBI-2026-0011', stage: 'under_review', section: { id: 1, title: 'Plant protection' }, article_type: 'research_article',
  subtopic: null, title: 'Stem rust resistance', abstract: 'We mapped Sr genes.', keywords: ['rust'], current_round: 1,
  submitted_at: '2026-10-01T00:00:00Z', withdrawn_at: null, contributors: [], declarations: {}, files: [], missing: [], decisions: [],
  reviews: [
    { round_number: 1, reviewer: 'Reviewer 1', comments: 'Replicate.', attachment: { id: 'f9', name: 'reviewer-1-round-1-attachment.pdf' } },
    { round_number: 1, reviewer: 'Reviewer 2', comments: 'Fine.' },
  ],
  timeline: [
    { at: '2026-10-01T00:00:00Z', event: 'Submitted' },
    { at: '2026-10-03T00:00:00Z', event: 'Sent for peer review' },
  ],
  production: [], article: null,
};

const editor = {
  id, reference: 'JBI-2026-0011', stage: 'under_review', section: { id: 1, title: 'Plant protection' }, article_type: 'research_article',
  subtopic: null, title: 'Stem rust resistance', abstract: 'We mapped Sr genes.', keywords: ['rust'], current_round: 1,
  submitted_at: '2026-10-01T00:00:00Z', is_in_house: false, handling_editor: { id: 'e1', name: 'Hina Editor' },
  withdrawn_at: null, withdrawal_reason: null,
  notes: [{ id: 'n1', body: 'Ask a cereal pathologist.', created_at: '2026-10-02T00:00:00Z', author: 'Hina Editor' }],
  similarity: { total: 5, max_source: 1, checked_at: '2026-10-02T00:00:00Z' }, contributors: [], declarations: {}, files: [], rounds: [],
  assignments: [
    {
      id: 'a1', round_number: 1, status: 'submitted', invited_at: '2026-10-03T00:00:00Z', responded_at: null, response_due: '2026-10-10T00:00:00Z',
      review_due: '2026-10-30T00:00:00Z', completed_at: null, decline_reason: null, closed_reason: null, reminders_sent: 0, escalated_at: null,
      reviewer_id: 'r1', given_name: 'Rafi', family_name: 'Reviewer', email: 'r@example.org', affiliation: 'NARC',
      originality: 4, design_soundness: 4, statistics: 4, conclusions: 4, clarity: 4, recommendation: 'accept',
      author_comments: 'Good.', editor_comments: null, conflict_declared: false, conflict_detail: null, report_submitted_at: '2026-10-20T00:00:00Z',
      attachment_id: 'f9', attachment_cleared: true, attachment_forwarded_at: null,
    },
  ],
  decisions: [], audit: [{ occurred_at: '2026-10-01T00:00:00Z', action: 'submission.submitted', actor_role: 'author', actor: 'Ayesha Malik', payload: {} }],
  templates: { desk_reject: 'x', decisions: { accept: 'x', minor_revision: 'x', major_revision: 'x', reject: 'x' } },
  frozen: false, frozen_reason: null, publication_blocked: false, misconduct_flagged: false, misconduct_note: null,
};

const review = {
  id: 'a1', status: 'in_progress', round_number: 1, invited_at: '2026-10-03T00:00:00Z', response_due: '2026-10-10T00:00:00Z',
  review_due: '2026-10-30T00:00:00Z', responded_at: '2026-10-04T00:00:00Z', completed_at: null,
  manuscript: { title: 'Stem rust resistance', abstract: 'We mapped Sr genes.', keywords: ['rust'], section: 'Plant protection', article_type: 'research_article' },
  files: [], attachment: { name: 'review-attachment-round-1.pdf', size_bytes: 2048 }, report: null,
};

const routes: Record<string, unknown> = {
  '/auth/me': me,
  [`/submissions/${id}`]: author,
  [`/editorial/submissions/${id}`]: editor,
  '/reviewer/assignments/a1': review,
  '/reviewer/assignments/form': [],
  '/public/checklist': [{ key: 'scope', text: 'The manuscript fits the journal’s aims and scope.' }],
  '/sections': [],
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

describe('author', () => {
  it('sees the history, the forwarded attachment under its neutral name, and can withdraw', async () => {
    const Page = (await import('../app/submissions/[id]/page')).default;
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }));
    expect(html).toContain('History');
    expect(html).toContain('Sent for peer review');
    expect(html).toContain('Attachment: reviewer-1-round-1-attachment.pdf');
    expect(html).toContain('Withdraw this submission');
  });

  it('cannot withdraw once accepted', async () => {
    routes[`/submissions/${id}`] = { ...author, stage: 'accepted' };
    const Page = (await import('../app/submissions/[id]/page')).default;
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }));
    routes[`/submissions/${id}`] = author;
    expect(html).not.toContain('Withdraw this submission');
  });

  it('confirms the checklist the api gives for the review model', async () => {
    routes[`/submissions/${id}`] = { ...author, stage: 'incomplete' };
    const Page = (await import('../app/submissions/[id]/edit/page')).default;
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ id }), searchParams: Promise.resolve({ step: '5' }) }));
    routes[`/submissions/${id}`] = author;
    expect(html).toContain('The manuscript fits the journal’s aims and scope.');
    expect(html).not.toContain('third person');
  });

  it('registration offers to review and asks for expertise', async () => {
    const Page = (await import('../app/register/page')).default;
    const html = renderToStaticMarkup(<Page />);
    expect(html).toContain('I am willing to review for the journal');
    expect(html).toContain('name="expertise"');
  });

  it('account page lets the user change the opt-ins', async () => {
    const Page = (await import('../app/account/page')).default;
    routes['/auth/sessions'] = [];
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
    expect(html).toContain('Save profile');
    expect(html).toMatch(/name="wants_review"[^>]*checked/);
  });
});

describe('editor', () => {
  it('sees the handling editor, notes in the history, and can forward a cleared attachment', async () => {
    const Page = (await import('../app/editorial/submissions/[id]/page')).default;
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ id }) }));
    expect(html).toContain('Hina Editor');
    expect(html).toContain('Ask a cereal pathologist.');
    expect(html).toContain('Forward to author');
    expect(html).toContain('Invite a reviewer by email');
  });

  // Regression (walk-through, 2026-11-15): the HEC export is the EiC's and
  // Journal Managers' alone; a section editor was shown a link that answered 403.
  it('shows the HEC export link to the Editor-in-Chief only', async () => {
    const Page = (await import('../app/editorial/submissions/[id]/page')).default;
    routes['/auth/me'] = { ...me, roles: [{ role: 'section_editor', section_id: 1 }] };
    expect(renderToStaticMarkup(await Page({ params: Promise.resolve({ id }) }))).not.toContain('HEC export');
    routes['/auth/me'] = { ...me, roles: [{ role: 'editor_in_chief', section_id: null }] };
    expect(renderToStaticMarkup(await Page({ params: Promise.resolve({ id }) }))).toContain('HEC export');
    routes['/auth/me'] = me;
  });

  it('has a people search', async () => {
    const Page = (await import('../app/editorial/people/page')).default;
    const html = renderToStaticMarkup(await Page());
    expect(html).toContain('Name, email or expertise');
  });
});

describe('reviewer', () => {
  it('sees their own attachment and may remove it while reviewing', async () => {
    const Page = (await import('../app/reviews/[id]/page')).default;
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ id: 'a1' }) }));
    expect(html).toContain('review-attachment-round-1.pdf');
    expect(html).toContain('Remove');
  });
});
