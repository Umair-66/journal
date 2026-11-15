import { expect, test } from '@playwright/test';
import { apiAs, as, orcid, save, seed, state, step, walkJson, WEB } from './walk';

// Flow 3: a section editor (MFA), the screening queue, a handling editor,
// people search, two invitations (one existing reviewer, one by email), an
// internal note — and the author cannot see the note.
const F = '3-editor';
const RUN = Date.now().toString(36);
const NOTE = `Walk note ${RUN}: check the irrigation design against the 2024 trial.`;

test('editor', async ({ browser }) => {
  const s = seed();
  const { subA, author } = state<{ subA: string; author: { email: string } }>();
  let page = await (await browser.newContext()).newPage();

  await step(F, 'sign in with MFA (enrol on first use)', page, async () => {
    page = await as(browser, s.editor);
    await expect(page).not.toHaveURL(/\/mfa|\/login/);
  });

  await step(F, 'screening queue lists the new submission', page, async () => {
    await page.goto(`${WEB}/editorial`);
    await expect(page.getByText(/Stomatal conductance of chickpea/).first()).toBeVisible();
  });

  await step(F, 'open it; assign the handling editor', page, async () => {
    await page.goto(`${WEB}/editorial/submissions/${subA}`);
    const card = page.getByRole('heading', { name: 'Handling editor' }).locator('..');
    await card.getByLabel('Find an editor by name or expertise').fill('Section-Editor-2');
    await card.getByRole('button', { name: 'Search editors' }).click();
    const assign = card.getByRole('button', { name: 'Assign' }).first();
    if (await assign.isEnabled()) await assign.click();
    await expect(card).toContainText(/Section-Editor-2/);
  });

  await step(F, 'screening: similarity, then send to review', page, async () => {
    if (await page.getByText(/under review/i).first().isVisible()) return 'already under review (rerun)';
    const screening = page.getByRole('heading', { name: 'Screening' }).locator('..');
    await screening.getByLabel('Similarity: total %').fill('6');
    await screening.getByLabel('Largest single source %').fill('2');
    await screening.getByRole('button', { name: 'Record' }).click();
    await screening.getByRole('button', { name: 'Send to review' }).click();
    await expect(page.getByText(/under review/i).first()).toBeVisible();
  });

  await step(F, 'people search: a reviewer by name', page, async () => {
    await page.goto(`${WEB}/editorial/people`);
    await page.getByLabel('Role').selectOption('reviewer');
    await page.getByLabel('Name, email or expertise').fill('Reviewer-01');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByRole('cell', { name: s.reviewer }).first()).toBeVisible();
  });

  await step(F, 'invite the existing reviewer', page, async () => {
    await page.goto(`${WEB}/editorial/submissions/${subA}`);
    const reviewers = page.getByRole('heading', { name: 'Reviewers' }).locator('..');
    await reviewers.getByLabel('Interest or name').fill('Reviewer-01');
    await reviewers.getByRole('button', { name: 'Search' }).click();
    // The seed ran twice: pick this run's account by its email.
    const row = reviewers.getByRole('row').filter({ hasText: s.reviewer });
    await row.getByRole('button', { name: 'Invite' }).click();
    await expect(row.getByText('Invited')).toBeVisible();
  });

  const byEmail = { email: `walk.reviewer.${RUN}@example.org`, given: 'Noor', family: 'Fatima' };
  await step(F, 'invite a new reviewer by email', page, async () => {
    const reviewers = page.getByRole('heading', { name: 'Reviewers' }).locator('..');
    await reviewers.getByText('Invite a reviewer by email').click();
    const form = reviewers.locator('details');
    await form.getByLabel('Email').fill(byEmail.email);
    await form.getByLabel('Given name').fill(byEmail.given);
    await form.getByLabel('Family name').fill(byEmail.family);
    await form.getByLabel('Affiliation').fill('Pakistan Agricultural Research Council');
    await form.getByLabel('Country (2 letters)').fill('PK');
    await form.getByLabel('ORCID iD').fill(orcid());
    await form.getByRole('button', { name: 'Invite' }).click();
    await expect(form.getByText(/Invited/)).toBeVisible();
    save({ newReviewer: byEmail });
  });

  await step(F, 'add an internal note', page, async () => {
    const notes = page.getByRole('heading', { name: /Notes and history/ }).locator('..');
    await notes.getByLabel('Add a note (editors only)').fill(NOTE);
    await notes.getByRole('button', { name: 'Add note' }).click();
    await expect(notes.getByText(NOTE)).toBeVisible();
  });

  await step(F, 'the author cannot see the note (page and api JSON)', null, async () => {
    const authorPage = await as(browser, author.email);
    await authorPage.goto(`${WEB}/submissions/${subA}`);
    const body = await authorPage.locator('body').innerText();
    if (body.includes(NOTE)) throw new Error('the note is on the author page');
    const res = await apiAs(authorPage, `/submissions/${subA}`);
    if (res.status !== 200) throw new Error(`author view ${res.status}`);
    const { keys } = walkJson(res.json);
    if (res.text.includes(NOTE) || res.text.includes('Walk note') || keys.has('notes') || keys.has('internal_note')) {
      throw new Error('the note (or a notes field) is in the author payload');
    }
    await authorPage.screenshot({ path: `${__dirname}/../../../test-screenshots/3-editor-author-view.png`, fullPage: true });
    return 'note absent from the page and the JSON; screenshot 3-editor-author-view.png';
  });
});
