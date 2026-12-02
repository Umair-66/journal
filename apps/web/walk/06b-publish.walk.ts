import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { apiAs, as, orcid, seed, sql, state, step, WEB } from './walk';

// Flow 6, continued: the issue gate, filling, publishing, and the article in
// public, OAI-PMH and DOAJ.
// Flow 6: copyedit → proof → galley → issue. An issue with fewer than five
// research articles is refused with a clear message; filled to five it
// publishes; the article page is live with its DOI; OAI-PMH and the DOAJ
// export carry it; the in-house cap is reported.
const F = '6-publish';
const fixture = (name: string) => resolve(__dirname, '../e2e/fixtures', name);
const WHY = 'Recorded during the manual walk-through.';

// A back-content research article entered by an admin, with its PDF.
async function manualArticle(admin: Page, n: number): Promise<string> {
  const section = Number(sql(`SELECT id FROM sections WHERE slug = 'agricultural-plant-sciences' AND journal_id = (SELECT id FROM journals WHERE slug = 'jbi')`));
  const res = await apiAs(admin, '/admin/articles/manual', {
    method: 'POST',
    body: {
      section_id: section,
      article_type: 'research_article',
      title: `Wheat rust resistance in Punjab landraces, study ${n}`,
      abstract: 'Back-content entered by the journal for the walk-through issue.',
      keywords: ['wheat', 'rust'],
      contributors: [{ given_name: 'Ayesha', family_name: `Khan${n}`, email: `ayesha.khan${n}@example.org`, affiliation: 'NARC', country: 'PK', orcid: orcid(), is_corresponding: true }],
      conflict_statement: 'None.', funding_statement: 'None.', data_statement: 'On request.', ethics_approval: 'Not applicable.', biosafety_approval: 'Not applicable.', ai_disclosure: 'None.',
      received_on: '2026-06-01', accepted_on: '2026-09-01',
      peer_review_note: 'Reviewed by two external reviewers before the journal moved to this platform.',
      justification: WHY,
    },
  });
  if (res.status !== 201) throw new Error(`manual entry ${res.status}: ${res.text.slice(0, 200)}`);
  const id = (res.json as { id: string }).id;
  const form = admin.request;
  const up = await form.post(`${WEB}/api/admin/articles/${id}/galley`, {
    headers: { 'x-jbi-csrf': '1', origin: WEB },
    multipart: { justification: WHY, file: { name: 'proof.pdf', mimeType: 'application/pdf', buffer: readFileSync(fixture('proof.pdf')) } },
  });
  if (up.status() !== 204) throw new Error(`galley ${up.status()}: ${(await up.text()).slice(0, 200)}`);
  return id;
}

test('publication', async ({ browser }) => {
  const s = seed();
  const { issueId } = state<{ issueId: string }>();
  const admin = await as(browser, s.admin);

  await step(F, 'publishing with one research article is refused with a clear message', admin, async () => {
    await admin.goto(`${WEB}/admin/issues/${issueId}`);
    const publish = admin.getByRole('heading', { name: 'Publish' }).locator('..');
    await publish.getByRole('button', { name: 'Publish this issue…' }).click();
    await publish.getByLabel(/Justification/).fill(WHY);
    await publish.getByLabel(/becomes public now/).check();
    await publish.getByRole('button', { name: 'Publish this issue', exact: true }).click();
    const alert = publish.getByRole('alert').filter({ hasText: /research article/i });
    await expect(alert).toBeVisible();
    const text = (await alert.innerText()).trim();
    if (!/5|five/i.test(text)) throw new Error(`message does not say how many are needed: "${text}"`);
    return text.slice(0, 200);
  });

  await step(F, 'fill the issue to five research articles', admin, async () => {
    for (let n = 1; n <= 4; n++) {
      const id = await manualArticle(admin, n);
      const res = await apiAs(admin, `/admin/issues/${issueId}/articles`, { method: 'POST', body: { article_id: id, justification: WHY } });
      if (res.status !== 204) throw new Error(`add ${res.status} ${res.text.slice(0, 200)}`);
    }
    await admin.goto(`${WEB}/admin/issues/${issueId}`);
    await expect(admin.getByText(/Stomatal conductance of chickpea/).first()).toBeVisible();
  });

  await step(F, 'publish the issue', admin, async () => {
    const publish = admin.getByRole('heading', { name: 'Publish' }).locator('..');
    await publish.getByRole('button', { name: 'Publish this issue…' }).click();
    await publish.getByLabel(/Justification/).fill(WHY);
    await publish.getByLabel(/becomes public now/).check();
    await publish.getByRole('button', { name: 'Publish this issue', exact: true }).click();
    await expect(publish.getByText('Done.')).toBeVisible();
    const status = sql(`SELECT status FROM issues WHERE public_id = '${issueId}'`);
    if (status !== 'published') throw new Error(`issue is ${status}`);
  });

  const reader = await (await browser.newContext()).newPage();
  await step(F, 'the article page is live, with its DOI (placeholder prefix)', reader, async () => {
    const { slug, doi } = state<{ slug: string; doi: string }>();
    await reader.goto(`${WEB}/articles/${slug}`);
    await expect(reader.getByRole('heading', { level: 1 })).toContainText('Stomatal conductance of chickpea');
    await expect(reader.getByText(doi).first()).toBeVisible();
    if (!doi.startsWith('10.XXXXX/')) throw new Error(`DOI prefix is not the placeholder: ${doi}`);
    const pdf = await reader.request.get((await reader.locator('head meta[name="citation_pdf_url"]').getAttribute('content'))!, { maxRedirects: 0 });
    if (pdf.status() !== 200) throw new Error(`galley ${pdf.status()}`);
    return doi;
  });

  await step(F, 'OAI-PMH returns it', reader, async () => {
    const { slug } = state<{ slug: string }>();
    const xml = await (await fetch(`${WEB}/oai?verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:jbi.example:${slug}`)).text();
    if (!xml.includes('Stomatal conductance of chickpea')) throw new Error(xml.slice(0, 300));
    const list = await (await fetch(`${WEB}/oai?verb=ListIdentifiers&metadataPrefix=oai_dc`)).text();
    if (!list.includes(slug)) throw new Error('not in ListIdentifiers');
    await reader.goto(`${WEB}/oai?verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:jbi.example:${slug}`);
  });

  await step(F, 'the DOAJ export includes it', admin, async () => {
    const res = await apiAs(admin, '/admin/deposits/doaj-export.json');
    if (res.status !== 200) throw new Error(`${res.status} ${res.text.slice(0, 200)}`);
    if (!res.text.includes('Stomatal conductance of chickpea')) throw new Error('article missing from the export');
    return `${(res.json as unknown[]).length} articles in the export`;
  });

  await step(F, 'the in-house cap is checked and reported', admin, async () => {
    await admin.goto(`${WEB}/admin/compliance`);
    const row = admin.getByRole('row').filter({ hasText: /In-house articles at most/ });
    await expect(row).toBeVisible();
    const text = await row.innerText();
    return text.replace(/\s+/g, ' ').slice(0, 200);
  });
});
