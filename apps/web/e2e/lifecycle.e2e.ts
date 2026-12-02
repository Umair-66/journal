import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { ApiSession, at, card, createUser, mailLink, orcid, PASSWORD, signIn, signInStaff, upload, WEB, WHY } from './helpers';

// DELIVERY_PLAN 5, end-to-end: register → submit → screen → assign two
// reviewers → both review → major revision → resubmit → accept → copyedit →
// proof → issue → publish → article page renders with tags. Every author,
// reviewer and editor step is done in the browser; the production rounds and
// issue assembly use staff api sessions (their pages have their own tests).

test.describe.configure({ mode: 'serial' });

const fixture = (name: string) => resolve(__dirname, 'fixtures', name);
const AREA = 'Agricultural and Plant Sciences';
const SUBTOPIC = 'Plant responses to drought, salinity, heavy metals, and other environmental stresses';
const INTEREST = `drought-e2e-${Date.now().toString(36)}`;
const TITLE = `Root architecture of wheat landraces under drought (${INTEREST})`;

const people = {
  eic: at('eic'),
  se: at('se'),
  r1: at('r1'),
  r2: at('r2'),
  ce: at('ce'),
  le: at('le'),
  pr: at('pr'),
  author: at('author'),
};
const secrets: Record<string, string> = {};
let submissionId = '';
let browser: Browser;
let published = { articleId: '', slug: '', doi: '' };

async function as(email: string, staff = false): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  if (staff) secrets[email] = await signInStaff(page, email, secrets[email]);
  else await signIn(page, email);
  return page;
}

test.beforeAll(async ({ browser: b }) => {
  browser = b;
  createUser(people.eic, 'Chief', ['editor_in_chief', 'journal_manager']);
  createUser(people.se, 'Section', ['section_editor'], ['--section', 'agricultural-plant-sciences']);
  createUser(people.r1, 'First-Reviewer', ['reviewer'], ['--interests', INTEREST]);
  createUser(people.r2, 'Second-Reviewer', ['reviewer'], ['--interests', INTEREST]);
  createUser(people.ce, 'Copy', ['copyeditor']);
  createUser(people.le, 'Layout', ['layout_editor']);
  createUser(people.pr, 'Proof', ['proofreader']);
});

test('an author registers and confirms the email address', async ({ page }) => {
  await page.goto(`${WEB}/register`);
  await page.getByLabel('Given name').fill('Sana');
  await page.getByLabel('Family name').fill('Mirza');
  await page.getByRole('textbox', { name: 'Email' }).fill(people.author);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByLabel('Affiliation').fill('University of Agriculture, Faisalabad');
  await page.getByLabel('Country (2-letter code)').fill('PK');
  await page.getByLabel('ORCID iD').fill(orcid());
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/register'));

  const link = await mailLink(people.author, 'Confirm your email address');
  await page.goto(link.replace(/^https?:\/\/[^/]+/, WEB));
  await expect(page.getByText(/confirmed|verified/i).first()).toBeVisible();
});

test('the author submits through the five-step wizard', async () => {
  const page = await as(people.author);
  await page.goto(`${WEB}/submit`);
  await page.getByLabel('Section').selectOption({ label: AREA });
  await page.getByLabel('Sub-topic').selectOption({ label: SUBTOPIC });
  await page.getByLabel('Article type').selectOption('research_article');
  await page.getByRole('button', { name: 'Save and continue' }).click();

  await page.getByLabel('Title').fill(TITLE);
  await page.getByLabel('Abstract').fill('We phenotyped root architecture in 120 wheat landraces under managed drought at three sites over two seasons.');
  await page.getByLabel('Keywords (separate with commas)').fill('wheat, drought, roots');
  const a1 = card(page, 'Author 1');
  await a1.getByLabel('given name').fill('Sana');
  await a1.getByLabel('family name').fill('Mirza');
  await a1.getByLabel('email').fill(people.author);
  await a1.getByLabel('affiliation').fill('University of Agriculture, Faisalabad');
  await a1.getByLabel('orcid').fill(orcid());
  await a1.getByLabel('country').fill('PK');
  await page.getByRole('button', { name: 'Save and continue' }).click();

  for (const [kind, file] of [['manuscript_anonymised', 'manuscript.docx'], ['title_page', 'title-page.pdf']] as const) {
    await page.locator('select[name=kind]').selectOption(kind);
    await page.locator('input[type=file]').setInputFiles(fixture(file));
    await page.getByRole('button', { name: 'Upload' }).click();
    await expect(page.getByText(file)).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue' }).click();

  for (const [label, value] of [
    ['Cover letter to the editor', 'Please consider our manuscript.'],
    ['Conflict of interest statement', 'None declared.'],
    ['Funding statement', 'None.'],
    ['Data availability statement', 'Available on request.'],
    ['Ethics approval', 'Not applicable.'],
    ['Biosafety approval', 'Not applicable.'],
    ['Use of generative AI', 'None.'],
  ] as const) {
    await page.getByLabel(label).fill(value);
  }
  await page.getByRole('button', { name: 'Save and continue' }).click();

  // Step 5 renders, then hydrates: tick only once it is interactive.
  await page.waitForLoadState('networkidle');
  const boxes = page.locator('fieldset input[type=checkbox]');
  await expect(boxes).toHaveCount(9);
  for (const box of await boxes.all()) {
    await box.check();
    await expect(box).toBeChecked();
  }
  await page.getByRole('button', { name: 'Submit manuscript' }).click();
  await page.waitForURL(/\/submissions\/[0-9a-f-]{36}\?submitted=1/);
  submissionId = new URL(page.url()).pathname.split('/')[2]!;
  await expect(page.getByText(/JBI-\d{4}-\d{4,}/).first()).toBeVisible();
});

test('the section editor screens it and invites two reviewers', async () => {
  const page = await as(people.se, true);
  await page.goto(`${WEB}/editorial/submissions/${submissionId}`);
  const screening = card(page, 'Screening');
  await screening.getByLabel('Similarity: total %').fill('8');
  await screening.getByLabel('Largest single source %').fill('2');
  await screening.getByRole('button', { name: 'Record' }).click();
  await screening.getByRole('button', { name: 'Send to review' }).click();
  await expect(page.getByText(/under review/i).first()).toBeVisible();

  const reviewers = card(page, 'Reviewers');
  await reviewers.getByLabel('Interest or name').fill(INTEREST);
  await reviewers.getByRole('button', { name: 'Search' }).click();
  // Regression (walk-through, 2026-11-15): each candidate shows an email, so
  // two reviewers with the same name can be told apart.
  await expect(reviewers.getByTestId('candidate-email').filter({ hasText: people.r1 })).toBeVisible();
  for (const name of ['First-Reviewer', 'Second-Reviewer']) {
    const row = reviewers.getByRole('row', { name: new RegExp(name) });
    await row.getByRole('button', { name: 'Invite' }).click();
    await expect(row.getByText('Invited')).toBeVisible();
  }
});

async function review(email: string, round: number, recommendation: string) {
  const link = await mailLink(email, round === 1 ? 'Invitation to review' : 'Invitation to review');
  const page = await as(email);
  await page.goto(link.replace(/^https?:\/\/[^/]+/, WEB));
  await page.getByRole('button', { name: /Accept — I will review/ }).click();
  for (const score of ['Originality', 'design', 'Statistics', 'Conclusions', 'Clarity']) {
    await page.getByLabel(new RegExp(`${score}.*\\(1 = poor, 5 = excellent\\)`, 'i')).selectOption('4');
  }
  await page.getByLabel(/^Recommendation/).selectOption(recommendation);
  await page.getByLabel(/Comments for the author/).fill(`Round ${round}: a careful study; please report the replication in the methods.`);
  await page.getByRole('button', { name: 'Submit report' }).click();
  await expect(card(page, 'Your report')).toContainText('Thank you');
}

test('both reviewers accept from the emailed link and report', async () => {
  await review(people.r1, 1, 'major_revision');
  await review(people.r2, 1, 'minor_revision');
});

async function decide(decision: string, resimilarity: boolean) {
  const page = await as(people.se, true);
  await page.goto(`${WEB}/editorial/submissions/${submissionId}`);
  if (resimilarity) {
    // A revised manuscript is checked again before acceptance, from the review stage.
    const check = card(page, 'Similarity check');
    await check.getByLabel('Similarity: total %').fill('7');
    await check.getByLabel('Largest single source %').fill('2');
    await check.getByRole('button', { name: 'Record' }).click();
    await expect(check.getByText(/Last recorded/)).toBeVisible();
  }
  const decisions = card(page, /Reports and decision/);
  await decisions.getByLabel('Decision').selectOption(decision);
  await decisions.getByRole('button', { name: 'Record decision and send letter' }).click();
  // (The page always holds one role=alert: Next's route announcer.)
  await expect(page.getByText(decision === 'accept' ? /accepted/i : /revision requested/i).first()).toBeVisible();
  await expect(decisions.getByRole('alert')).toHaveCount(0);
}

test('the editor asks for a major revision, and the author resubmits', async () => {
  await decide('major_revision', false);
  const page = await as(people.author);
  await page.goto(`${WEB}/submissions/${submissionId}`);
  await expect(page.getByText('Revision requested').first()).toBeVisible();
  // The reviewers' comments reach the author without their names.
  await expect(page.getByText(/Round 1: a careful study/).first()).toBeVisible();
  await expect(page.getByText(/First-Reviewer|Second-Reviewer/)).toHaveCount(0);
  const panel = card(page, 'Revision requested');
  for (const [kind, file] of [['revised_clean', 'revised.docx'], ['response_to_reviewers', 'response.docx']] as const) {
    await panel.locator('select[name=kind]').selectOption(kind);
    await panel.locator('input[type=file]').setInputFiles(fixture(file));
    await panel.getByRole('button', { name: 'Upload' }).click();
    await expect(panel.getByText(file)).toBeVisible();
  }
  await panel.getByRole('button', { name: 'Resubmit revision' }).click();
  await expect(page.getByText(/under review/i).first()).toBeVisible();
});

test('round two: both recommend acceptance, and the editor accepts', async () => {
  await review(people.r1, 2, 'accept');
  await review(people.r2, 2, 'accept');
  await decide('accept', true);
  const page = await as(people.author);
  await page.goto(`${WEB}/submissions/${submissionId}`);
  await expect(page.getByText(/accepted/i).first()).toBeVisible();
});

test('copyedit, proof, issue and publication; the article page carries its Scholar tags', async () => {
  const id = submissionId;
  const se = await new ApiSession().login(people.se, secrets[people.se]);
  const author = await new ApiSession().login(people.author);
  await se.call('POST', `/production/submissions/${id}/start`);
  const ce = await new ApiSession().login(people.ce);
  await ce.call('POST', `/production/submissions/${id}/copyedits`, undefined, upload(readFileSync(fixture('copyedited.docx')), 'copyedited.docx'));
  let view = await author.call<{ production: { id: string }[] }>('GET', `/submissions/${id}`);
  await author.call('POST', `/submissions/${id}/production/${view.production.at(-1)!.id}/respond`, { approve: true });
  await se.call('POST', `/production/submissions/${id}/start-proofreading`);
  const le = await new ApiSession().login(people.le);
  await le.call('POST', `/production/submissions/${id}/proofs`, undefined, upload(readFileSync(fixture('proof.pdf')), 'proof.pdf'));
  view = await author.call('GET', `/submissions/${id}`);
  const proof = view.production.at(-1)!.id;
  await author.call('POST', `/submissions/${id}/production/${proof}/respond`, { approve: true });
  const pr = await new ApiSession().login(people.pr);
  await pr.call('POST', `/production/submissions/${id}/rounds/${proof}/sign-off`);
  await le.call('POST', `/production/submissions/${id}/galley`);
  const prod = await se.call<{ article: { id: string } }>('GET', `/production/submissions/${id}`);

  // The EiC signs in through the browser once (MFA enrolment), then assembles an issue.
  const eicPage = await as(people.eic, true);
  await eicPage.close();
  const eic = await new ApiSession().login(people.eic, secrets[people.eic]);
  const volume = 100 + Math.floor(Math.random() * 800);
  const issue = await eic.call<{ id: string }>('POST', '/admin/issues', { volume, number: 1, year: 2027, scheduled_for: '2027-03-31', justification: WHY });
  await eic.call('PATCH', `/admin/issues/${issue.id}`, { status: 'in_preparation', justification: WHY });
  await eic.call('POST', `/admin/issues/${issue.id}/articles`, { article_id: prod.article.id, justification: WHY });
  const placed = await se.call<{ article: { slug: string; doi: string }; publishable: { ok: boolean; failed: string[] } }>('GET', `/production/submissions/${id}`);
  expect(placed.publishable.failed).toEqual([]);
  await se.call('POST', `/production/articles/${prod.article.id}/publish`);
  await eic.call('PUT', `/admin/issues/${issue.id}/order`, { articles: [{ article_id: prod.article.id, first_page: 1, last_page: 12 }], justification: WHY });
  await eic.call('POST', `/admin/issues/${issue.id}/publish`, { justification: WHY, override: { justification: 'Browser test issue with a single article.' } });

  // The public article page, as a reader and as Google Scholar see it.
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${WEB}/articles/${placed.article.slug}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE);
  const meta = (name: string) => page.locator(`head meta[name="${name}"]`).first().getAttribute('content');
  expect(await meta('citation_title')).toBe(TITLE);
  expect(await meta('citation_journal_title')).toBe('Journal of Bioscience Integration');
  expect(await meta('citation_doi')).toBe(placed.article.doi);
  expect(await meta('citation_volume')).toBe(String(volume));
  expect(await meta('citation_pdf_url')).toMatch(/\/galleys\/[0-9a-f-]{36}\.pdf$/);
  expect(await page.locator('head meta[name="citation_author"]').count()).toBeGreaterThan(0);
  const pdf = await page.request.get((await meta('citation_pdf_url'))!, { maxRedirects: 0 });
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  published = { articleId: prod.article.id, slug: placed.article.slug, doi: placed.article.doi };
});

test('retraction: the original stays online, marked; the notice has its own DOI; OAI-PMH marks it deleted', async () => {
  const eic = await new ApiSession().login(people.eic, secrets[people.eic]);
  const notice = await eic.call<{ doi: string; slug: string }>('POST', `/admin/articles/${published.articleId}/notices`, {
    kind: 'retraction',
    notice_text: 'This article is retracted at the authors’ request: the seed lots were mislabelled.',
    justification: WHY,
  });
  expect(notice.doi).toBe(`${published.doi}.r`);

  const page = await (await browser.newContext()).newPage();
  await page.goto(`${WEB}/articles/${published.slug}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(TITLE);
  const banner = page.getByTestId('retraction-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('remains online for the record');
  await expect(banner.locator(`a[href="/articles/${notice.slug}"]`)).toBeVisible();

  await page.goto(`${WEB}/articles/${notice.slug}`);
  await expect(page.getByText(/seed lots were mislabelled/).first()).toBeVisible();
  await expect(page.getByText(notice.doi).first()).toBeVisible();
  await expect(page.locator(`a[href="/articles/${published.slug}"]`).first()).toBeVisible();

  const oai = await (await fetch(`${WEB}/oai?verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:jbi.example:${published.slug}`)).text();
  expect(oai).toContain('status="deleted"');
});
