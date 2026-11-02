import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { makeDocx } from './docx';
import { draft, reviewed } from './fixtures';
import { createTestApp, loginAs, randomOrcid, type TestApp } from './helpers';

// Phase 1R.4 features on the public site: the settings-driven notice, fees
// page and submissions switch; the board from board_members; announcements;
// the contact form.

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

async function set(key: string, value: unknown) {
  await t.db.query(`UPDATE journal_settings SET value = $2 WHERE journal_id = (SELECT id FROM journals WHERE slug = 'jbi') AND key = $1`, [key, JSON.stringify(value)]);
}
afterEach(async () => {
  await set('submissions_open', true);
  await set('show_fees_page', true);
  await set('site_notice', '');
  await set('contact_email', '[Contact email]');
});

describe('site switches', () => {
  it('reports the notice and switches in /public/site', async () => {
    await set('site_notice', 'The site is read-only on Sunday.');
    const site = await t.http().get('/public/site').expect(200);
    expect(site.body).toMatchObject({ site_notice: 'The site is read-only on Sunday.', submissions_open: true, show_fees_page: true });
    expect(site.body).toMatchObject({ publishing_model: 'tbc', fees_status: 'tbc' });
  });

  it('hides the fees page, and its link, when show_fees_page is off', async () => {
    await t.http().get('/public/pages/fees').expect(200);
    await set('show_fees_page', false);
    await t.http().get('/public/pages/fees').expect(404);
    const site = await t.http().get('/public/site').expect(200);
    expect(site.body.policies.map((p: { slug: string }) => p.slug)).not.toContain('fees');
    expect(site.body.show_fees_page).toBe(false);
  });

  it('refuses new submissions when closed (403), and lets revisions carry on', async () => {
    const { user, agent } = await loginAs(t);
    const id = await draft(t, agent, user);
    const w = await reviewed(t);
    await w.editorAgent
      .post(`/editorial/submissions/${w.id}/decisions`)
      .send({ decision: 'major_revision', letter_to_author: 'Please revise the statistics section thoroughly.' })
      .expect(204);

    await set('submissions_open', false);
    const created = await agent.post('/submissions').send({ section_id: 1, article_type: 'research_article' }).expect(403);
    expect(created.body.code).toBe('submissions_closed');
    await agent.post(`/submissions/${id}/submit`).send({ checklist: {} }).expect(403);

    for (const [kind, name] of [['revised_clean', 'r.docx'], ['response_to_reviewers', 'resp.docx']]) {
      await w.authorAgent.post(`/submissions/${w.id}/files`).field('kind', kind!).attach('file', await makeDocx(), name!).expect(201);
    }
    await w.authorAgent.post(`/submissions/${w.id}/resubmit`).expect(200);
  });
});

describe('editorial board from board_members', () => {
  it('lists shown members only, in order, with no email anywhere', async () => {
    const orcid = randomOrcid();
    await t.db.query(
      `INSERT INTO board_members (journal_id, role_group, name, degrees, affiliation, country, orcid, ord, visible, photo_key) VALUES
         ((SELECT id FROM journals WHERE slug = 'jbi'), 'Associate Editor', 'Dr Second Shown', 'PhD', 'NIAB', 'Pakistan', NULL, 2, true, NULL),
         ((SELECT id FROM journals WHERE slug = 'jbi'), 'Editor-in-Chief', 'Dr First Shown', 'PhD', 'CUHK', 'China', $1, 1, true, 'board/x.png'),
         ((SELECT id FROM journals WHERE slug = 'jbi'), 'Associate Editor', 'Dr Not Consented', 'PhD', 'UAF', 'Pakistan', NULL, 0, false, NULL)`,
      [orcid],
    );
    const res = await t.http().get('/public/board-members').expect(200);
    const names = res.body.map((m: { name: string }) => m.name);
    expect(names.indexOf('Dr First Shown')).toBeLessThan(names.indexOf('Dr Second Shown'));
    expect(names).not.toContain('Dr Not Consented');
    expect(res.body.find((m: { name: string }) => m.name === 'Dr First Shown')).toMatchObject({
      role_group: 'Editor-in-Chief',
      orcid,
      photo_url: `${process.env.PUBLIC_FILES_URL}/board/x.png`,
    });
    expect(JSON.stringify(res.body)).not.toContain('@');
    expect(Object.keys(res.body[0]).sort()).toEqual(
      ['affiliation', 'bio', 'country', 'degrees', 'expertise', 'name', 'orcid', 'photo_url', 'profile_url', 'role_group'].sort(),
    );
  });

  it('is what the DOAJ board checkpoint now reads', async () => {
    const jm = await loginAs(t, { roles: ['journal_manager'] });
    await t.db.query(`INSERT INTO board_members (journal_id, role_group, name, visible) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), 'Section Editor', 'Dr Missing Details', true)`);
    const res = await jm.agent.get('/admin/compliance').expect(200);
    const check = res.body.checks.find((c: { key: string }) => c.key === 'board_listed');
    expect(check.state).toBe('fail');
    expect(check.reason).toContain('Dr Missing Details');
  });
});

describe('announcements', () => {
  it('shows visible ones dated today or earlier, newest first', async () => {
    await t.db.query(
      `INSERT INTO announcements (journal_id, title, body_markdown, published_on, visible) VALUES
         ((SELECT id FROM journals WHERE slug = 'jbi'), 'Older news', 'a', current_date - 10, true),
         ((SELECT id FROM journals WHERE slug = 'jbi'), 'Newer news', 'b', current_date - 1, true),
         ((SELECT id FROM journals WHERE slug = 'jbi'), 'Hidden news', 'c', current_date - 2, false),
         ((SELECT id FROM journals WHERE slug = 'jbi'), 'Future news', 'd', current_date + 5, true)`,
    );
    const res = await t.http().get('/public/announcements').expect(200);
    const titles = res.body.map((a: { title: string }) => a.title);
    expect(titles.indexOf('Newer news')).toBeLessThan(titles.indexOf('Older news'));
    expect(titles).not.toContain('Hidden news');
    expect(titles).not.toContain('Future news');
  });
});

describe('contact form', () => {
  const message = { name: 'A Reader', email: 'reader@example.org', topic: 'Submissions', message: 'How long does review take?' };

  it('stores the message, and does not email a placeholder address', async () => {
    const before = t.mail.sent.length;
    await t.http().post('/public/contact').send(message).expect(202);
    const row = await t.db.one('SELECT 1 FROM contact_messages WHERE email = $1 AND message = $2', [message.email, message.message]);
    expect(row).toBeDefined();
    expect(t.mail.sent.length).toBe(before);
  });

  it('emails the editorial office once its address is real, from noreply with no Reply-To', async () => {
    await set('contact_email', 'editor@journal.example.org');
    await t.http().post('/public/contact').send({ ...message, message: 'Second message for the office.' }).expect(202);
    const mail = t.mail.to('editor@journal.example.org').at(-1)!;
    expect(mail.text).toContain('Second message for the office.');
    expect(mail.text).toContain('reader@example.org');
    expect(mail.raw).not.toMatch(/^Reply-To:/im);
  });

  it('drops a filled honeypot silently, and refuses bad input (400)', async () => {
    await t.http().post('/public/contact').send({ ...message, message: 'Buy cheap pills now', website: 'http://spam.example' }).expect(202);
    await t.http().post('/public/contact').send({ ...message, topic: 'Not a topic' }).expect(400);
    await t.http().post('/public/contact').send({ ...message, email: 'not-an-email' }).expect(400);
    expect(await t.db.one(`SELECT 1 FROM contact_messages WHERE message = 'Buy cheap pills now'`)).toBeUndefined();
  });
});
