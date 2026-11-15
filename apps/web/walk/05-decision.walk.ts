import { resolve } from 'node:path';
import { expect, test, type Browser } from '@playwright/test';
import { apiAs, as, local, mail, PASS, seed, state, step, walkJson, WEB } from './walk';

// Flow 5: the editor reads the reviews; the author sees the comments without
// any reviewer identity (page and api JSON); minor revision; the author
// uploads tracked and clean copies; round two; acceptance.
const F = '5-decision';
const fixture = (name: string) => resolve(__dirname, '../e2e/fixtures', name);

async function report(browser: Browser, email: string, recommendation: string, round: number) {
  const page = await as(browser, email);
  await page.goto(`${WEB}/reviews`);
  // The newest invitation for this submission's round.
  const { subA } = state<{ subA: string }>();
  const list = (await apiAs(page, '/reviewer/assignments')).json as { id: string; round_number: number; status: string; title: string }[];
  const a = list.find((x) => x.round_number === round && /Stomatal conductance/.test(x.title) && x.status !== 'submitted' && x.status !== 'cancelled');
  if (!a) throw new Error(`no round ${round} assignment for ${email} on ${subA}`);
  await page.goto(`${WEB}/reviews/${a.id}`);
  const accept = page.getByRole('button', { name: /Accept — I will review/ });
  if (await accept.isVisible()) await accept.click();
  for (const score of ['Originality', 'design', 'Statistics', 'Conclusions', 'Clarity']) {
    await page.getByLabel(new RegExp(`${score}.*\\(1 = poor, 5 = excellent\\)`, 'i')).selectOption('4');
  }
  await page.getByLabel(/^Recommendation/).selectOption(recommendation);
  await page.getByLabel(/Comments for the author/).fill(`Round ${round}: the revision addresses my points; the design is adequate.`);
  await page.getByRole('button', { name: 'Submit report' }).click();
  await expect(page.getByRole('heading', { name: 'Your report' }).locator('..')).toContainText('Thank you');
  return page;
}

test('decision and revision', async ({ browser }) => {
  const s = seed();
  const { subA, author, newReviewer } = state<{ subA: string; author: { email: string }; newReviewer: { email: string; given: string; family: string } }>();

  let page = await (await browser.newContext()).newPage();
  await step(F, 'the reviewer invited by email sets a password from the emailed link', page, async () => {
    const m = await mail(newReviewer.email, 'account');
    await page.goto(local(m.link));
    await page.getByLabel(/New password|Password/).first().fill(PASS);
    const confirm = page.getByLabel(/Confirm|again/i);
    if (await confirm.count()) await confirm.fill(PASS);
    await page.getByRole('button', { name: /password/i }).click();
    await expect(page.getByText(/Password changed/)).toBeVisible();
  });

  await step(F, 'the second reviewer accepts and reports', page, async () => {
    page = await report(browser, newReviewer.email, 'minor_revision', 1);
  });

  let editor = await (await browser.newContext()).newPage();
  await step(F, 'the editor sees both reports, with reviewer names', editor, async () => {
    editor = await as(browser, s.editor);
    await editor.goto(`${WEB}/editorial/submissions/${subA}`);
    const card = editor.getByRole('heading', { name: /Reports and decision/ }).locator('..');
    await expect(card).toContainText('Reviewer-01');
    await expect(card).toContainText(newReviewer.family);
    await expect(card).toContainText('soil moisture at sowing');
  });

  await step(F, 'decide: minor revision', editor, async () => {
    const card = editor.getByRole('heading', { name: /Reports and decision/ }).locator('..');
    await card.getByLabel('Decision').selectOption('minor_revision');
    await card.getByRole('button', { name: 'Record decision and send letter' }).click();
    await expect(editor.getByText(/revision requested/i).first()).toBeVisible();
  });

  let authorPage = await (await browser.newContext()).newPage();
  await step(F, 'the author sees the comments, but no reviewer identity (page and api JSON)', authorPage, async () => {
    authorPage = await as(browser, author.email);
    await authorPage.goto(`${WEB}/submissions/${subA}`);
    await expect(authorPage.getByText(/soil moisture at sowing/).first()).toBeVisible();
    const body = await authorPage.locator('body').innerText();
    for (const t of ['Reviewer-01', s.reviewer, newReviewer.family, newReviewer.email, 'Walk reviewer', 'no conflict']) {
      if (body.includes(t)) throw new Error(`"${t}" visible to the author`);
    }
    const res = await apiAs(authorPage, `/submissions/${subA}`);
    const { keys, strings } = walkJson(res.json);
    for (const k of ['reviewer_id', 'editor_comments', 'assignment_id', 'conflict_detail']) if (keys.has(k)) throw new Error(`author payload has "${k}"`);
    for (const t of ['Reviewer-01', s.reviewer, newReviewer.family, newReviewer.email, 'Walk reviewer']) {
      if (strings.some((v) => v.includes(t))) throw new Error(`author payload contains "${t}"`);
    }
    return 'reviewers shown as "Reviewer 1", "Reviewer 2"';
  });

  await step(F, 'the author uploads tracked and clean copies and a response, and resubmits', authorPage, async () => {
    const panel = authorPage.getByRole('heading', { name: 'Revision requested' }).locator('..');
    for (const [kind, file] of [['revised_tracked', 'revised.docx'], ['revised_clean', 'copyedited.docx'], ['response_to_reviewers', 'response.docx']] as const) {
      await panel.locator('select[name=kind]').selectOption(kind);
      await panel.locator('input[type=file]').setInputFiles(fixture(file));
      await panel.getByRole('button', { name: 'Upload' }).click();
      await expect(panel.getByText(file)).toBeVisible();
    }
    await panel.getByRole('button', { name: 'Resubmit revision' }).click();
    await expect(authorPage.getByText(/under review/i).first()).toBeVisible();
  });

  await step(F, 'round two: both reviewers are re-invited and recommend acceptance', null, async () => {
    await report(browser, s.reviewer, 'accept', 2);
    await report(browser, newReviewer.email, 'accept', 2);
  });

  await step(F, 'the editor re-checks similarity and accepts', editor, async () => {
    editor = await as(browser, s.editor);
    await editor.goto(`${WEB}/editorial/submissions/${subA}`);
    const check = editor.getByRole('heading', { name: 'Similarity check' }).locator('..');
    await check.getByLabel('Similarity: total %').fill('5');
    await check.getByLabel('Largest single source %').fill('2');
    await check.getByRole('button', { name: 'Record' }).click();
    await expect(check.getByText(/Last recorded/)).toBeVisible();
    const card = editor.getByRole('heading', { name: /Reports and decision/ }).locator('..');
    await card.getByLabel('Decision').selectOption('accept');
    await card.getByRole('button', { name: 'Record decision and send letter' }).click();
    await expect(editor.getByText(/accepted/i).first()).toBeVisible();
  });

  await step(F, 'the author is told, and sees "Accepted"', authorPage, async () => {
    await mail(author.email, 'Decision');
    await authorPage.goto(`${WEB}/submissions/${subA}`);
    await expect(authorPage.getByText(/accepted/i).first()).toBeVisible();
  });
});
