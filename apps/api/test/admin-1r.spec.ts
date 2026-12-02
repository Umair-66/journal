import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { contributor } from './fixtures';
import { PDF_BYTES, PNG_BYTES } from './docx';
import { auditActions, createTestApp, createUser, loginAs, PASSWORD, randomOrcid, sectionId, type TestApp } from './helpers';
import { createArticle, createIssue } from './publishing-fixtures';

// Phase 1R.5: the admin additions. Every action is justified and audited;
// every route answers 403 to anyone but site admins and Journal Managers.

const WHY = 'Recorded for the Phase 1R admin tests.';

let t: TestApp;
let admin: TestAgent;
let adminId: string;
let chief: TestAgent;
let savedSettings: { key: string; value: unknown }[];

beforeAll(async () => {
  t = await createTestApp();
  savedSettings = (await t.db.query<{ key: string; value: unknown }>(`SELECT key, value FROM journal_settings WHERE journal_id = (SELECT id FROM journals WHERE slug = 'jbi')`)).rows;
  const jm = await loginAs(t, { roles: ['journal_manager'] });
  admin = jm.agent;
  adminId = jm.user.id;
  chief = (await loginAs(t, { roles: ['editor_in_chief'] })).agent;
});
// Other files read the settings: leave them as found.
afterAll(async () => {
  for (const s of savedSettings) {
    await t.db.query(`UPDATE journal_settings SET value = $2 WHERE journal_id = (SELECT id FROM journals WHERE slug = 'jbi') AND key = $1`, [s.key, JSON.stringify(s.value)]);
  }
  await t.close();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function galleysReachable() {
  const real = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) =>
    String(input).startsWith(String(process.env.PUBLIC_FILES_URL))
      ? new Response('%PDF-1.4', { status: 200, headers: { 'content-type': 'application/pdf' } })
      : real(input as RequestInfo, init),
  ));
}

async function lastEvent(action: string, subjectId: string) {
  return t.db.one<{ actor_id: string; payload: Record<string, unknown> }>(
    'SELECT actor_id, payload FROM audit_events WHERE action = $1 AND subject_id = $2 ORDER BY id DESC LIMIT 1',
    [action, subjectId],
  );
}

// ------------------------------------------------------------ settings

describe('site settings', () => {
  it('edits every site key, each change audited with before and after', async () => {
    await admin.put('/admin/config/settings/submissions_open').send({ value: false, justification: WHY }).expect(204);
    await admin.put('/admin/config/settings/show_fees_page').send({ value: false, justification: WHY }).expect(204);
    await admin.put('/admin/config/settings/site_notice').send({ value: 'Maintenance on Sunday.', justification: WHY }).expect(204);
    await admin.put('/admin/config/settings/site_notice').send({ value: '', justification: WHY }).expect(204);
    await admin.put('/admin/config/settings/review_model').send({ value: 'double_blind', justification: WHY }).expect(204);
    await admin.put('/admin/config/settings/review_model').send({ value: 'single_anonymised', justification: WHY }).expect(204);
    await admin.put('/admin/config/settings/publishing_model').send({ value: 'open_access', justification: WHY }).expect(204);
    await admin.put('/admin/config/settings/publishing_model').send({ value: 'tbc', justification: WHY }).expect(204);
    await admin.put('/admin/config/settings/fees_status').send({ value: 'none', justification: WHY }).expect(204);
    await admin.put('/admin/config/settings/fees_status').send({ value: 'tbc', justification: WHY }).expect(204);
    await admin.put('/admin/config/settings/publication_frequency').send({ value: 'Quarterly', justification: WHY }).expect(204);
    // Back to the seeded placeholder: other suites read the seed.
    await t.db.query(`UPDATE journal_settings SET value = '"[Publication frequency — to be confirmed]"' WHERE key = 'publication_frequency'`);
    await admin.put('/admin/config/settings/submissions_open').send({ value: true, justification: WHY }).expect(204);

    const event = await lastEvent('admin.setting_updated', 'setting:submissions_open');
    expect(event).toMatchObject({ actor_id: adminId, payload: { before: false, after: true, justification: WHY } });
    const listed = await admin.get('/admin/config').expect(200);
    const keys = listed.body.settings.filter((s: { group?: string }) => s.group === 'site').map((s: { key: string }) => s.key);
    expect(keys).toEqual(['submissions_open', 'show_fees_page', 'site_notice', 'publication_frequency', 'publishing_model', 'fees_status', 'review_model']);
  });

  it('refuses values of the wrong kind (400) and a missing justification (400)', async () => {
    await admin.put('/admin/config/settings/submissions_open').send({ value: 'yes', justification: WHY }).expect(400);
    await admin.put('/admin/config/settings/review_model').send({ value: 'open', justification: WHY }).expect(400);
    await admin.put('/admin/config/settings/publishing_model').send({ value: '', justification: WHY }).expect(400);
    await admin.put('/admin/config/settings/publishing_model').send({ value: 'Open access', justification: WHY }).expect(400);
    await admin.put('/admin/config/settings/fees_status').send({ value: 'free', justification: WHY }).expect(400);
    await admin.put('/admin/config/settings/issn_online').send({ value: true, justification: WHY }).expect(400);
    await admin.put('/admin/config/settings/show_fees_page').send({ value: true }).expect(400);
  });

  it('is closed to the Editor-in-Chief (403)', async () => {
    await chief.put('/admin/config/settings/submissions_open').send({ value: false, justification: WHY }).expect(403);
  });
});

// ------------------------------------------------------------ board

describe('editorial board', () => {
  it('adds a member hidden, edits, shows, hides, reorders and removes — every step audited', async () => {
    const a = await admin.post('/admin/board').send({ role_group: 'Editor-in-Chief', name: 'Dr Test Chief', orcid: randomOrcid(), justification: WHY }).expect(201);
    const b = await admin.post('/admin/board').send({ role_group: 'Associate Editor', name: 'Dr Test Associate', ord: 5, justification: WHY }).expect(201);
    let list = (await admin.get('/admin/board').expect(200)).body as { id: string; visible: boolean }[];
    expect(list.find((m) => m.id === a.body.id)!.visible).toBe(false);

    await admin.patch(`/admin/board/${a.body.id}`).send({ degrees: 'PhD', affiliation: 'Test University', justification: WHY }).expect(204);
    await admin.patch(`/admin/board/${a.body.id}`).send({ visible: true, justification: 'Written consent on file, 2026-10-30.' }).expect(204);
    await admin.patch(`/admin/board/${a.body.id}`).send({ visible: false, justification: WHY }).expect(204);
    expect(await auditActions(t.db, a.body.id)).toEqual([
      'admin.board_member_added', 'admin.board_member_updated', 'admin.board_member_shown', 'admin.board_member_hidden',
    ]);

    list = (await admin.get('/admin/board').expect(200)).body;
    const ids = list.map((m) => m.id);
    await admin.put('/admin/board/order').send({ ids: [...ids].reverse(), justification: WHY }).expect(204);
    expect(((await admin.get('/admin/board').expect(200)).body as { id: string }[]).map((m) => m.id)).toEqual([...ids].reverse());
    await admin.put('/admin/board/order').send({ ids: ids.slice(1), justification: WHY }).expect(422);

    await admin.delete(`/admin/board/${b.body.id}`).send({ justification: WHY }).expect(204);
    expect(await auditActions(t.db, b.body.id)).toContain('admin.board_member_removed');
    await admin.delete(`/admin/board/${b.body.id}`).send({ justification: WHY }).expect(404);
  });

  it('takes a PNG or JPEG photo into the public bucket, and nothing else', async () => {
    const m = await admin.post('/admin/board').send({ role_group: 'Section Editor', name: 'Dr Photo', justification: WHY }).expect(201);
    const res = await admin.post(`/admin/board/${m.body.id}/photo`).field('justification', WHY).attach('file', PNG_BYTES, 'me.png').expect(201);
    // Phase 9: under the journal's own prefix.
    expect(res.body.photo_url).toMatch(new RegExp(`^${process.env.PUBLIC_FILES_URL}/journals/${t.jbi}/board/.+\\.png$`));
    const key = res.body.photo_url.slice(String(process.env.PUBLIC_FILES_URL).length + 1);
    expect(await t.storage.get(process.env.S3_BUCKET_PUBLIC!, key)).toEqual(PNG_BYTES);
    await admin.post(`/admin/board/${m.body.id}/photo`).field('justification', WHY).attach('file', PDF_BYTES, 'me.png').expect(422);
    await admin.post(`/admin/board/${m.body.id}/photo`).field('justification', WHY).attach('file', PDF_BYTES, 'me.pdf').expect(422);
    expect(await auditActions(t.db, m.body.id)).toContain('admin.board_photo_uploaded');
  });

  it('refuses an unknown role group or a bad ORCID (400), and non-admins (403)', async () => {
    await admin.post('/admin/board').send({ role_group: 'Grand Vizier', name: 'Dr X', justification: WHY }).expect(400);
    await admin.post('/admin/board').send({ role_group: 'Editor-in-Chief', name: 'Dr X', orcid: '1234', justification: WHY }).expect(400);
    await chief.post('/admin/board').send({ role_group: 'Editor-in-Chief', name: 'Dr X', justification: WHY }).expect(403);
    await chief.get('/admin/board').expect(403);
  });
});

// ------------------------------------------------------------ announcements

describe('announcements', () => {
  it('creates, edits, hides and deletes, audited', async () => {
    const a = await admin.post('/admin/announcements').send({ title: 'Call for papers', body_markdown: 'Submit by **March**.', justification: WHY }).expect(201);
    await admin.patch(`/admin/announcements/${a.body.id}`).send({ visible: false, justification: WHY }).expect(204);
    await admin.patch(`/admin/announcements/${a.body.id}`).send({ title: 'Call for papers, issue 2', published_on: '2026-11-01', justification: WHY }).expect(204);
    const list = (await admin.get('/admin/announcements').expect(200)).body as { id: string; title: string; visible: boolean; published_on: string }[];
    expect(list.find((x) => x.id === a.body.id)).toMatchObject({ title: 'Call for papers, issue 2', visible: false, published_on: '2026-11-01' });
    await admin.delete(`/admin/announcements/${a.body.id}`).send({ justification: WHY }).expect(204);
    expect(await auditActions(t.db, a.body.id)).toEqual([
      'admin.announcement_added', 'admin.announcement_updated', 'admin.announcement_updated', 'admin.announcement_removed',
    ]);
  });

  it('is closed to non-admins (403)', async () => {
    await chief.post('/admin/announcements').send({ title: 'Nope', body_markdown: 'Nope.', justification: WHY }).expect(403);
  });
});

// ------------------------------------------------------------ contact inbox

describe('contact inbox', () => {
  it('lists open messages and marks them handled or open again, audited', async () => {
    const m = await t.db.one<{ id: string }>(
      `INSERT INTO contact_messages (journal_id, name, email, topic, message) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), 'Reader', 'reader@example.org', 'Access', 'How do I read issue 1?') RETURNING id`,
    );
    const open = (await admin.get('/admin/messages?status=open').expect(200)).body as { id: string }[];
    expect(open.map((x) => x.id)).toContain(m!.id);
    await admin.post(`/admin/messages/${m!.id}/handled`).send({ handled: true, justification: WHY }).expect(204);
    const handled = (await admin.get('/admin/messages?status=handled').expect(200)).body as { id: string; handled_by: string }[];
    expect(handled.find((x) => x.id === m!.id)!.handled_by).toBeTruthy();
    await admin.post(`/admin/messages/${m!.id}/handled`).send({ handled: false, justification: WHY }).expect(204);
    expect(await auditActions(t.db, m!.id)).toEqual(['admin.contact_handled', 'admin.contact_reopened']);
    await chief.get('/admin/messages').expect(403);
  });
});

// ------------------------------------------------------------ manual entry

describe('articles entered by hand', () => {
  let section: number;
  beforeAll(async () => {
    section = await sectionId(t.db);
  });

  function enter(overrides: Record<string, unknown> = {}) {
    return admin.post('/admin/articles/manual').send({
      section_id: section,
      article_type: 'research_article',
      title: 'Back issue: wheat landraces of Sindh',
      abstract: 'Published in 2025 under the earlier system.',
      keywords: ['wheat', 'landraces'],
      contributors: [contributor({ is_corresponding: true })],
      conflict_statement: 'None declared.',
      funding_statement: 'None.',
      data_statement: 'Not applicable.',
      ethics_approval: 'Not applicable.',
      biosafety_approval: 'Not applicable.',
      ai_disclosure: 'None.',
      accepted_on: '2026-03-01',
      peer_review_note: 'Two external reviews in 2025; reports held by the Editor-in-Chief.',
      justification: WHY,
      ...overrides,
    });
  }

  it('enters an article that is not the admin’s own submission and needs no production', async () => {
    const res = await enter().expect(201);
    expect(res.body.reference).toMatch(/^JBI-\d{4}-\d{4,}$/);
    const row = await t.db.one<{ stage: string; entered_manually: boolean; submitter_id: string }>(
      `SELECT s.stage, a.entered_manually, s.submitter_id FROM articles a JOIN submissions s ON s.id = a.submission_id WHERE a.id = $1`,
      [res.body.id],
    );
    expect(row).toMatchObject({ stage: 'scheduled', entered_manually: true, submitter_id: adminId });
    const mine = (await admin.get('/submissions').expect(200)).body as { reference: string }[];
    expect(mine.map((s) => s.reference)).not.toContain(res.body.reference);
    const work = (await admin.get('/production').expect(200)).body as { reference: string }[];
    expect(work.map((s) => s.reference)).not.toContain(res.body.reference);
    expect(await auditActions(t.db, res.body.id)).toEqual(['admin.article_entered']);
  });

  it('goes public only through the publish gate: issue (DOI), PDF, then publish', async () => {
    const { body } = await enter().expect(201);
    galleysReachable();
    // No DOI and no galley yet: the gate names both, and nothing changes.
    const refused = await admin.post(`/admin/articles/${body.id}/publish`).send({ justification: WHY }).expect(422);
    expect(refused.body.failed).toEqual(expect.arrayContaining(['doi', 'galley']));
    expect(refused.body.failed).not.toContain('reports');
    expect(refused.body.failed).not.toContain('accept_decision');

    const issue = await createIssue(t.db);
    await admin.post(`/admin/issues/${issue.public_id}/articles`).send({ article_id: body.id, justification: WHY }).expect(204);
    await admin.post(`/admin/articles/${body.id}/galley`).field('justification', WHY).attach('file', PNG_BYTES, 'a.pdf').expect(422);
    await admin.post(`/admin/articles/${body.id}/galley`).field('justification', WHY).attach('file', PDF_BYTES, 'a.pdf').expect(204);
    await admin.post(`/admin/articles/${body.id}/publish`).send({ justification: WHY }).expect(204);

    const article = await t.db.one<{ slug: string; published_at: Date | null }>('SELECT slug, published_at FROM articles WHERE id = $1', [body.id]);
    expect(article!.published_at).not.toBeNull();
    const page = await t.http().get(`/public/articles/${article!.slug}`).expect(200);
    expect(page.body.title).toBe('Back issue: wheat landraces of Sindh');
    expect(await auditActions(t.db, body.id)).toEqual(['admin.article_entered', 'admin.article_galley_uploaded', 'admin.article_published']);
    await admin.post(`/admin/articles/${body.id}/publish`).send({ justification: WHY }).expect(409);
  });

  it('refuses the manual routes for an article that came through the workflow (409)', async () => {
    const a = await createArticle(t.db, { published: false });
    await admin.post(`/admin/articles/${a.id}/publish`).send({ justification: WHY }).expect(409);
    await admin.post(`/admin/articles/${a.id}/galley`).field('justification', WHY).attach('file', PDF_BYTES, 'a.pdf').expect(409);
  });

  it('counts against the in-house cap when an author is on the board, and is refused over it (422)', async () => {
    const orcid = randomOrcid();
    await t.db.query(`INSERT INTO board_members (journal_id, role_group, name, orcid) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), 'Associate Editor', 'Dr In House', $1)`, [orcid]);
    // A year with no other acceptances: one in-house article would be 100%.
    const res = await enter({ accepted_on: '2031-05-01', contributors: [contributor({ orcid, is_corresponding: true })] }).expect(422);
    expect(res.body.gate).toBe('in_house_cap');
    // With nine others accepted that year, the tenth may be in-house.
    for (let i = 0; i < 9; i++) await createArticle(t.db, { acceptedAt: '2031-02-01T00:00:00Z' });
    const ok = await enter({ accepted_on: '2031-05-01', contributors: [contributor({ orcid, is_corresponding: true })] }).expect(201);
    const s = await t.db.one<{ is_in_house: boolean }>('SELECT s.is_in_house FROM articles a JOIN submissions s ON s.id = a.submission_id WHERE a.id = $1', [ok.body.id]);
    expect(s!.is_in_house).toBe(true);
  });

  it('requires a peer-review note and one corresponding author (400); non-admins get 403', async () => {
    await enter({ peer_review_note: '' }).expect(400);
    await enter({ contributors: [contributor(), contributor()] }).expect(400);
    await chief.post('/admin/articles/manual').send({}).expect(403);
  });
});

// ------------------------------------------------------------ suspension

describe('article suspension', () => {
  it('takes a published article out of public view and OAI-PMH, and back', async () => {
    const a = await createArticle(t.db, { title: 'Suspendable stem rust article' });
    await t.http().get(`/public/articles/${a.slug}`).expect(200);
    await admin.post(`/admin/articles/${a.id}/suspend`).send({ justification: WHY }).expect(204);
    await admin.post(`/admin/articles/${a.id}/suspend`).send({ justification: WHY }).expect(409);
    await t.http().get(`/public/articles/${a.slug}`).expect(404);
    const search = await t.http().get('/public/search').query({ q: 'Suspendable' }).expect(200);
    expect(search.body).toEqual([]);
    const oai = await t.http().get('/oai').query({ verb: 'GetRecord', metadataPrefix: 'oai_dc', identifier: `oai:jbi.example:${a.slug}` }).expect(200);
    expect(oai.text).toContain('status="deleted"');

    await admin.post(`/admin/articles/${a.id}/unsuspend`).send({ justification: WHY }).expect(204);
    await t.http().get(`/public/articles/${a.slug}`).expect(200);
    expect(await auditActions(t.db, a.id)).toEqual(['admin.article_suspended', 'admin.article_unsuspended']);
  });

  it('stops a suspended article from publishing: the publish gate’s publication block', async () => {
    galleysReachable();
    const a = await createArticle(t.db, { published: false });
    await admin.post(`/admin/articles/${a.id}/suspend`).send({ justification: WHY }).expect(204);
    const { PublicationService } = await import('../src/publishing/publication.service');
    await expect(t.app.get(PublicationService).assertPublishable(t.jbi, a.id)).rejects.toMatchObject({ failed: ['publication_not_blocked'] });
  });

  it('is closed to non-admins (403)', async () => {
    const a = await createArticle(t.db);
    await chief.post(`/admin/articles/${a.id}/suspend`).send({ justification: WHY }).expect(403);
  });
});

// ------------------------------------------------------------ reset link

describe('reset link', () => {
  it('emails the link when there is a mail service, and never shows or audits it', async () => {
    const u = await createUser(t.db);
    const res = await admin.post(`/admin/users/${u.id}/reset-link`).send({ justification: WHY }).expect(201);
    expect(res.body).toEqual({ emailed: true, expires_in_hours: 1 });
    expect(t.mail.lastLink(u.email)).toContain('/reset-password?token=');
    const event = await lastEvent('admin.reset_link_issued', u.id);
    expect(event!.payload).toMatchObject({ shown_on_screen: false });
    expect(JSON.stringify(event!.payload)).not.toContain('token');
  });

  it('shows the link on screen when there is no mail service, and the link works', async () => {
    process.env.SMTP_ENABLED = 'false';
    const noMail = await createTestApp();
    try {
      const jm = await loginAs(noMail, { roles: ['journal_manager'] });
      const u = await createUser(noMail.db);
      const res = await jm.agent.post(`/admin/users/${u.id}/reset-link`).send({ justification: WHY }).expect(201);
      expect(res.body).toMatchObject({ emailed: false, expires_in_hours: 24 });
      expect(noMail.mail.to(u.email)).toEqual([]);
      const token = new URL(res.body.link).searchParams.get('token')!;
      await noMail.http().post('/auth/password-reset').send({ token, password: `${PASSWORD}-new` }).expect(204);
      const event = await noMail.db.one<{ payload: Record<string, unknown> }>(
        `SELECT payload FROM audit_events WHERE action = 'admin.reset_link_issued' AND subject_id = $1`,
        [u.id],
      );
      expect(event!.payload).toMatchObject({ shown_on_screen: true });
      expect(JSON.stringify(event!.payload)).not.toContain(token);
      await (await loginAs(noMail, { roles: ['editor_in_chief'] })).agent.post(`/admin/users/${u.id}/reset-link`).send({ justification: WHY }).expect(403);
    } finally {
      delete process.env.SMTP_ENABLED;
      await noMail.close();
    }
  });
});
