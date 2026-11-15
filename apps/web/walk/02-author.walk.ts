import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { local, mail, orcid, PASS, save, SHOTS, step, WEB } from './walk';

// Flow 2: an author registers (willing to review), verifies the address,
// submits through the full wizard, sees the timeline, withdraws one
// submission and submits another.
const F = '2-author';
const RUN = Date.now().toString(36);
const fixture = (name: string) => resolve(__dirname, '../e2e/fixtures', name);
// A real 1×1 PNG, as a figure.
const PNG = resolve(SHOTS, 'figure-1.png');
writeFileSync(PNG, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

const author = { email: `walk.author.${RUN}@example.org`, given: 'Hina', family: 'Qureshi', orcid: orcid() };
const coauthor = { email: `walk.coauthor.${RUN}@example.org`, given: 'Bilal', family: 'Anwar', orcid: orcid() };

async function wizard(page: Page, title: string): Promise<string> {
  await page.goto(`${WEB}/submit`);
  await page.getByLabel('Section').selectOption({ label: 'Agricultural and Plant Sciences' });
  await page.getByLabel('Sub-topic').selectOption({ index: 1 });
  await page.getByLabel('Article type').selectOption('research_article');
  await page.getByRole('button', { name: 'Save and continue' }).click();

  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Abstract').fill('We measured stomatal conductance in twelve chickpea lines under three irrigation regimes over two seasons, and report heritability and genotype-by-environment interaction.');
  await page.getByLabel('Keywords (separate with commas)').fill('chickpea, drought, stomata');
  await page.getByRole('button', { name: 'Add an author' }).click();
  for (const [i, p] of [author, coauthor].entries()) {
    const c = page.getByRole('heading', { name: `Author ${i + 1}` }).locator('..');
    await c.getByLabel('given name').fill(p.given);
    await c.getByLabel('family name').fill(p.family);
    await c.getByLabel('email').fill(p.email);
    await c.getByLabel('affiliation').fill(i === 0 ? 'University of Agriculture, Faisalabad' : 'Quaid-i-Azam University');
    await c.getByLabel('orcid').fill(p.orcid);
    await c.getByLabel('country').fill('PK');
  }
  await page.getByRole('button', { name: 'Save and continue' }).click();

  for (const [kind, file] of [['manuscript_anonymised', fixture('manuscript.docx')], ['title_page', fixture('title-page.pdf')], ['figure', PNG]] as const) {
    await page.locator('select[name=kind]').selectOption(kind);
    await page.locator('input[type=file]').setInputFiles(file);
    await page.getByRole('button', { name: 'Upload' }).click();
    await expect(page.getByText(file.split(/[\\/]/).pop()!).first()).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue' }).click();

  for (const [label, value] of [
    ['Cover letter to the editor', 'Please consider our manuscript for the Agricultural and Plant Sciences section.'],
    ['Conflict of interest statement', 'None declared.'],
    ['Funding statement', 'Funded by the university research office.'],
    ['Data availability statement', 'Data are available from the corresponding author.'],
    ['Ethics approval', 'Not applicable.'],
    ['Biosafety approval', 'Not applicable.'],
    ['Use of generative AI', 'None.'],
  ] as const) {
    await page.getByLabel(label).fill(value);
  }
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.waitForLoadState('networkidle');
  const boxes = page.locator('fieldset input[type=checkbox]');
  await expect(boxes.first()).toBeVisible();
  for (const box of await boxes.all()) {
    await box.check();
    await expect(box).toBeChecked();
  }
  await page.getByRole('button', { name: 'Submit manuscript' }).click();
  await page.waitForURL(/\/submissions\/[0-9a-f-]{36}\?submitted=1/);
  return new URL(page.url()).pathname.split('/')[2]!;
}

test('author', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  save({ author });

  await step(F, 'register, willing to review', page, async () => {
    await page.goto(`${WEB}/register`);
    await page.getByLabel('Given name').fill(author.given);
    await page.getByLabel('Family name').fill(author.family);
    await page.getByRole('textbox', { name: 'Email' }).fill(author.email);
    await page.getByLabel('Password').fill(PASS);
    await page.getByLabel('Affiliation').fill('University of Agriculture, Faisalabad');
    await page.getByLabel('Country (2-letter code)').fill('PK');
    await page.getByLabel('ORCID iD').fill(author.orcid);
    await page.getByLabel(/willing to review/i).check();
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/register'));
  });

  await step(F, 'verify the address from Mailpit', page, async () => {
    const m = await mail(author.email, 'Confirm your email address');
    await page.goto(local(m.link));
    await expect(page.getByText(/confirmed|verified/i).first()).toBeVisible();
  });

  await step(F, 'sign in', page, async () => {
    await page.context().clearCookies();
    await page.goto(`${WEB}/login`);
    await page.getByLabel('Email').fill(author.email);
    await page.getByLabel('Password').fill(PASS);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
    const me = await (await page.request.get(`${WEB}/api/auth/me`)).json();
    if (!me.wants_review) throw new Error('wants_review was not saved');
  });

  let first = '';
  await step(F, 'submit through the full wizard (docx, figure, 2 ORCID authors, checklist)', page, async () => {
    first = await wizard(page, `Stomatal conductance of chickpea under deficit irrigation (walk ${RUN})`);
    await expect(page.getByText(/JBI-\d{4}-\d{4,}/).first()).toBeVisible();
    save({ subA: first });
    return first;
  });

  await step(F, 'confirmation email', page, async () => {
    await mail(author.email, 'Submission received');
  });

  await step(F, 'dashboard lists it, with a timeline', page, async () => {
    await page.goto(`${WEB}/journal`);
    await expect(page.getByText(/Stomatal conductance of chickpea/).first()).toBeVisible();
    await page.goto(`${WEB}/submissions/${first}`);
    const history = page.getByRole('heading', { name: 'History' }).locator('..');
    await expect(history).toContainText('Submitted');
    await expect(history).toContainText('Draft started');
  });

  let second = '';
  await step(F, 'submit a second manuscript', page, async () => {
    second = await wizard(page, `Seed priming and chickpea emergence in saline soils (walk ${RUN})`);
    return second;
  });

  await step(F, 'withdraw the second, with a reason', page, async () => {
    await page.goto(`${WEB}/submissions/${second}`);
    await page.getByRole('button', { name: 'Withdraw this submission…' }).click();
    await page.getByLabel('Why are you withdrawing it?').fill('We found an error in the salinity measurements and will resubmit later.');
    await page.getByLabel(/cannot be undone/).check();
    await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
    await expect(page.getByText(/Withdrawn on/).first()).toBeVisible();
  });

  await step(F, 'submit another in its place', page, async () => {
    const third = await wizard(page, `Seed priming and chickpea emergence in saline soils, corrected (walk ${RUN})`);
    save({ subB: third, subWithdrawn: second });
    return third;
  });
});
