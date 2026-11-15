import { expect, test, type Locator, type Page } from '@playwright/test';
import { apiAs, as, orcid, PASS, seed, state, step, WEB } from './walk';

// Flow 7: the journal's admin portal.
const F = '7-admin';
const WHY = 'Recorded during the manual walk-through.';
const RUN = Date.now().toString(36);

// Opens an AdminAction, fills its fields and justification, submits it.
async function act(scope: Page | Locator, label: string | RegExp, fill: (form: Locator) => Promise<void> = async () => undefined, confirm = false) {
  await scope.getByRole('button', { name: typeof label === 'string' ? `${label}…` : label }).first().click();
  // has: is matched inside each form, so it is built from the page.
  const root = 'page' in scope && typeof scope.page === 'function' && !('goto' in scope) ? (scope as Locator).page() : (scope as Page);
  const form = scope.locator('form').filter({ has: root.getByLabel(/Justification/) }).last();
  await fill(form);
  await form.getByLabel(/Justification/).fill(WHY);
  if (confirm) await form.locator('input[type=checkbox][required]').last().check();
  await form.locator('button[type=submit], button:not([type])').first().click();
  await expect(form.getByText('Done.')).toBeVisible();
}

test('admin', async ({ browser }) => {
  const s = seed();
  const admin = await as(browser, s.admin);

  await step(F, 'suspend a user; they can no longer sign in', admin, async () => {
    await admin.goto(`${WEB}/admin/users?q=${encodeURIComponent(s.reviewer2)}`);
    await admin.getByRole('link', { name: /Reviewer-02/ }).first().click();
    await act(admin, 'Suspend', undefined, true);
    const login = await fetch(`${WEB}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: s.reviewer2, password: PASS }) });
    if (login.status !== 401) throw new Error(`suspended user signs in: ${login.status}`);
    await admin.reload();
    await act(admin, 'Reactivate');
    return 'sign-in refused (401) while suspended; reactivated afterwards';
  });

  await step(F, 'suspend an article: it vanishes from the public site', admin, async () => {
    await admin.goto(`${WEB}/admin/articles?q=${encodeURIComponent('study 1')}`);
    // The published copy (with a DOI) of the back-content article.
    const row = admin.getByRole('row').filter({ hasText: 'Wheat rust resistance in Punjab landraces, study 1' }).filter({ hasText: '10.XXXXX' }).first();
    const slug = (await row.innerText()).match(/jbi\.v\d+i\d+\.\d+/i)?.[0]?.toLowerCase();
    await act(row, 'Suspend', undefined, true);
    if (!slug) throw new Error('no slug on the row');
    const res = await fetch(`${WEB}/articles/${slug}`);
    if (res.status !== 404) throw new Error(`suspended article answers ${res.status}`);
    await admin.reload();
    await act(admin.getByRole('row').filter({ hasText: 'Wheat rust resistance in Punjab landraces, study 1' }).filter({ hasText: '10.XXXXX' }).first(), 'Reinstate');
    if ((await fetch(`${WEB}/articles/${slug}`)).status !== 200) throw new Error('not back after reinstating');
    return `${slug}: 404 while suspended, 200 reinstated`;
  });

  await step(F, 'close submissions: the wizard is blocked, then reopen', admin, async () => {
    const toggle = async (open: boolean) => {
      await admin.goto(`${WEB}/admin/config?tab=settings`);
      const row = admin.getByRole('row').filter({ hasText: 'Accept new submissions' });
      await act(row, 'Change', async (form) => {
        const box = form.getByLabel('Accept new submissions');
        if (open) await box.check();
        else await box.uncheck();
      });
    };
    await toggle(false);
    const { author } = state<{ author: { email: string } }>();
    const a = await as(browser, author.email);
    await a.goto(`${WEB}/submit`);
    const body = await a.locator('body').innerText();
    await a.screenshot({ path: `${__dirname}/../../../test-screenshots/7-admin-submissions-closed.png`, fullPage: true });
    const api = await apiAs(a, '/submissions', { method: 'POST', body: { section_id: 1, article_type: 'research_article', subtopic: null } });
    await toggle(true);
    if (!/closed/i.test(body)) throw new Error('the wizard does not say submissions are closed');
    if (api.status !== 403) throw new Error(`api answered ${api.status}`);
    return 'wizard shows closed; POST /submissions 403; reopened (screenshot 7-admin-submissions-closed.png)';
  });

  await step(F, 'add a board member and reorder', admin, async () => {
    await admin.goto(`${WEB}/admin/board`);
    await act(admin, 'Add a board member', async (form) => {
      await form.getByLabel('Role').selectOption({ label: 'Associate Editor' });
      await form.getByLabel('Name as published (with title)').fill(`Dr Walk Member ${RUN}`);
      await form.getByLabel('Degrees (PhD, MBBS…)').fill('PhD');
      await form.getByLabel('Affiliation').fill('University of Sindh');
      await form.getByLabel('Country').fill('Pakistan');
      await form.getByLabel('ORCID iD').fill(orcid());
    });
    await admin.reload();
    const item = admin.getByRole('heading', { name: new RegExp(`Dr Walk Member ${RUN}`) }).locator('..');
    await act(item, (await item.getByRole('button', { name: 'Move up…' }).count()) ? 'Move up' : 'Move down');
  });

  await step(F, 'post an announcement; it is public', admin, async () => {
    await admin.goto(`${WEB}/admin/announcements`);
    await act(admin, 'Post an announcement', async (form) => {
      await form.getByLabel('Title').fill(`Call for papers ${RUN}`);
      await form.getByLabel('Text (markdown)').fill('Submissions on **drought biology** are welcome for the next issue.');
    });
    const pub = await (await fetch(`${WEB}/announcements`)).text();
    if (!pub.includes(`Call for papers ${RUN}`)) throw new Error('not on /announcements');
  });

  await step(F, 'contact inbox: mark the reader’s message handled', admin, async () => {
    await admin.goto(`${WEB}/admin/messages`);
    const msg = admin.locator('li, tr, div.rounded').filter({ hasText: 'how do I subscribe to new issues' }).last();
    await act(msg, 'Mark handled');
    // Handled messages leave the default (open) list.
    await admin.goto(`${WEB}/admin/messages?status=handled`);
    await expect(admin.locator('div.rounded').filter({ hasText: 'how do I subscribe to new issues' }).last().getByRole('button', { name: 'Reopen…' })).toBeVisible();
  });

  await step(F, 'manual article entry (back-content) in the browser', admin, async () => {
    await admin.goto(`${WEB}/admin/articles`);
    await admin.getByRole('button', { name: /Enter an article|Enter back-content|Enter/ }).first().click();
    await admin.getByLabel('Section').selectOption({ label: 'Agricultural and Plant Sciences' });
    await admin.getByLabel('Article type').selectOption('editorial');
    await admin.getByLabel('Title', { exact: true }).fill(`Editorial: the first year (walk ${RUN})`);
    await admin.getByLabel('Abstract').fill('An editorial entered by hand during the walk-through.');
    await admin.getByLabel('Keywords (comma-separated)').fill('editorial');
    for (const [k, v] of [['given name', 'Zaid'], ['family name', 'Editor'], ['email', `editor.${RUN}@example.org`], ['affiliation', 'Test University'], ['orcid', orcid()], ['country', 'PK']] as const) {
      await admin.getByLabel(k, { exact: true }).first().fill(v);
    }
    for (const label of ['Conflict of interest statement', 'Funding statement', 'Data availability statement', 'Ethics approval', 'Biosafety approval', 'Use of generative AI']) {
      await admin.getByLabel(label, { exact: true }).fill('Not applicable.');
    }
    await admin.getByLabel('Accepted').fill('2026-10-01');
    await admin.getByLabel('Peer review').fill('An editorial: not peer reviewed, as the policy states.');
    await admin.getByLabel('Justification (recorded in the audit log)').fill(WHY);
    await admin.getByRole('button', { name: 'Enter article' }).click();
    await expect(admin.getByText(/JBI-\d{4}-\d{4,}/).first()).toBeVisible();
  });

  const sectionEditor = await as(browser, s.editor);
  await step(F, 'a section editor is not offered the HEC export (EiC and Journal Managers only)', sectionEditor, async () => {
    const { subA } = state<{ subA: string }>();
    await sectionEditor.goto(`${WEB}/editorial/submissions/${subA}`);
    if (await sectionEditor.getByRole('link', { name: /HEC export/ }).count()) throw new Error('link shown');
    const res = await sectionEditor.request.get(`${WEB}/api/editorial/submissions/${subA}/audit-export.pdf`);
    if (res.status() !== 403) throw new Error(`api ${res.status()}`);
    return 'no link; api 403';
  });

  const editor = await as(browser, s.eic);
  await step(F, 'HEC audit export downloads as a PDF (Editor-in-Chief)', editor, async () => {
    const { subA } = state<{ subA: string }>();
    await editor.goto(`${WEB}/editorial/submissions/${subA}`);
    const href = (await editor.getByRole('link', { name: /HEC export/ }).getAttribute('href'))!;
    const res = await editor.request.get(`${WEB}${href}`);
    const buf = await res.body();
    if (res.status() !== 200 || buf.subarray(0, 5).toString() !== '%PDF-') throw new Error(`${res.status()} ${res.headers()['content-type']}`);
    return `${res.headers()['content-disposition']}, ${buf.length} bytes`;
  });
});
