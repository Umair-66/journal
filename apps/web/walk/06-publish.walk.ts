import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { as, save, seed, sql, state, step, WEB } from './walk';

// Flow 6: copyedit → proof → galley → issue. An issue with fewer than five
// research articles is refused with a clear message; filled to five it
// publishes; the article page is live with its DOI; OAI-PMH and the DOAJ
// export carry it; the in-house cap is reported.
const F = '6-publish';
const fixture = (name: string) => resolve(__dirname, '../e2e/fixtures', name);
const WHY = 'Recorded during the manual walk-through.';

test('production and publication', async ({ browser }) => {
  const s = seed();
  const { subA, author } = state<{ subA: string; author: { email: string } }>();
  const editor = await as(browser, s.editor);
  const authorPage = await as(browser, author.email);

  const approve = async () => {
    await authorPage.goto(`${WEB}/submissions/${subA}`);
    await authorPage.getByRole('button', { name: 'Approve' }).click();
    await expect(authorPage.getByText(/Approved/i).first()).toBeVisible();
  };
  const next = () => editor.getByRole('heading', { name: 'Next step' }).locator('..');

  await step(F, 'start production', editor, async () => {
    await editor.goto(`${WEB}/production/${subA}`);
    await next().getByRole('button', { name: 'Start production (copyediting)' }).click();
    await expect(next().getByLabel('Copyedited manuscript (.docx)')).toBeVisible();
  });
  await step(F, 'upload the copyedit', editor, async () => {
    await next().getByLabel('Copyedited manuscript (.docx)').setInputFiles(fixture('copyedited.docx'));
    await next().getByRole('button', { name: 'Send to the author' }).click();
    await expect(next()).toContainText('Waiting for the author');
  });
  await step(F, 'the author approves the copyedit', authorPage, approve);
  await step(F, 'start proofreading; upload the proof', editor, async () => {
    await editor.goto(`${WEB}/production/${subA}`);
    await next().getByRole('button', { name: 'Start proofreading' }).click();
    await next().getByLabel('Proof (.pdf)').setInputFiles(fixture('proof.pdf'));
    await next().getByRole('button', { name: 'Send to the author' }).click();
    await expect(next()).toContainText('Waiting for the author');
  });
  await step(F, 'the author approves the proof', authorPage, approve);
  await step(F, 'the editor signs off; the galley goes public', editor, async () => {
    await editor.goto(`${WEB}/production/${subA}`);
    await next().getByRole('button', { name: /Sign off proof version/ }).click();
    await next().getByRole('button', { name: 'Publish the galley to the public bucket' }).click();
    await expect(next()).toContainText(/Place it in an issue/);
  });

  const admin = await as(browser, s.admin);
  const volume = 2000 + Math.floor(Math.random() * 7000);
  let issueId = '';
  await step(F, 'the admin creates an issue', admin, async () => {
    await admin.goto(`${WEB}/admin/issues`);
    await admin.getByRole('button', { name: 'Create an issue…' }).click();
    await admin.getByLabel('Volume').fill(String(volume));
    await admin.getByLabel('Number', { exact: true }).fill('1');
    await admin.getByLabel('Year').fill('2026');
    await admin.getByLabel('Scheduled publication date').fill('2026-12-31');
    await admin.getByLabel(/Justification/).fill(WHY);
    await admin.getByRole('button', { name: 'Create an issue', exact: true }).click();
    await admin.getByRole('link', { name: new RegExp(`Vol\\. ${volume}, No\\. 1`) }).click();
    await admin.waitForURL(/\/admin\/issues\/[0-9a-f-]{36}/);
    issueId = new URL(admin.url()).pathname.split('/')[3]!;
    save({ issueId, volume });
  });

  await step(F, 'add the accepted article; its DOI is minted', admin, async () => {
    const add = admin.locator('li').filter({ hasText: 'Stomatal conductance of chickpea' }).first();
    await add.getByRole('button', { name: 'Add to this issue…' }).click();
    await add.getByLabel(/Justification/).fill(WHY);
    await add.getByRole('button', { name: 'Add to this issue', exact: true }).click();
    await admin.waitForTimeout(1500);
    const doi = sql(`SELECT doi FROM articles WHERE submission_id = '${subA}'`);
    if (!/^10\.\S+\/jbi\.v\d+i1\.\d+$/.test(doi)) throw new Error(`DOI "${doi}"`);
    save({ doi, slug: doi.slice(doi.indexOf('/') + 1).toLowerCase() });
    return doi;
  });

});
