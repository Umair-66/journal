import { inflateRawSync } from 'node:zlib';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { apiAs, as, local, mail, save, seed, sql, state, step, walkJson, WEB } from './walk';

// Flow 4: a reviewer accepts from the emailed link; the payload carries no
// author identity (page and api JSON); the manuscript is served only once
// scrubbed, and without the author in its properties; the reviewer reports
// with scores and an attachment.
const F = '4-reviewer';
const AUTHOR_TRACES = ['Hina', 'Qureshi', 'Bilal', 'Anwar', 'Faisalabad', 'Quaid-i-Azam', 'walk.author', 'walk.coauthor'];
const FORBIDDEN_KEYS = ['contributors', 'submitter_id', 'given_name', 'family_name', 'affiliation', 'orcid', 'email', 'title_page'];

// The text of one entry in a .docx (zip), stored or deflated.
function zipEntry(buf: Buffer, name: string): string | null {
  for (let i = 0; i < buf.length - 30; i++) {
    if (buf.readUInt32LE(i) !== 0x04034b50) continue;
    const method = buf.readUInt16LE(i + 8);
    const size = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26);
    const extra = buf.readUInt16LE(i + 28);
    const entry = buf.subarray(i + 30, i + 30 + nameLen).toString();
    if (entry !== name) continue;
    const data = buf.subarray(i + 30 + nameLen + extra, i + 30 + nameLen + extra + size);
    return (method === 8 ? inflateRawSync(data) : data).toString('utf8');
  }
  return null;
}

test('reviewer', async ({ browser }) => {
  const s = seed();
  const { subA } = state<{ subA: string }>();
  let page = await (await browser.newContext()).newPage();
  let assignment = '';

  await step(F, 'accept from the emailed link', page, async () => {
    const m = await mail(s.reviewer, 'Invitation to review');
    page = await as(browser, s.reviewer);
    await page.goto(local(m.link));
    assignment = new URL(page.url()).pathname.split('/')[2]!;
    const accept = page.getByRole('button', { name: /Accept — I will review/ });
    if (await accept.isVisible()) await accept.click();
    await expect(page.getByRole('heading', { name: 'Files' })).toBeVisible();
    save({ assignment });
    return assignment;
  });

  await step(F, 'no author names or affiliations on the page', page, async () => {
    const body = await page.locator('body').innerText();
    const hit = AUTHOR_TRACES.find((t) => body.includes(t));
    if (hit) throw new Error(`"${hit}" is visible to the reviewer`);
  });

  await step(F, 'no author identity in the api JSON', page, async () => {
    const res = await apiAs(page, `/reviewer/assignments/${assignment}`);
    if (res.status !== 200) throw new Error(`status ${res.status}`);
    const { keys, strings } = walkJson(res.json);
    const badKey = FORBIDDEN_KEYS.find((k) => keys.has(k));
    if (badKey) throw new Error(`payload has the key "${badKey}"`);
    const hit = AUTHOR_TRACES.find((t) => strings.some((v) => v.includes(t)));
    if (hit) throw new Error(`payload contains "${hit}"`);
    return `${keys.size} keys, none identifying`;
  });

  let files: { id: string; kind: string; name: string }[] = [];
  await step(F, 'only scrubbed, releasable files are listed; the title page is refused', page, async () => {
    files = ((await apiAs(page, `/reviewer/assignments/${assignment}`)).json as { files: typeof files }).files;
    if (files.some((f) => f.kind === 'title_page')) throw new Error('the title page is listed');
    const unscrubbed = sql(`SELECT count(*) FROM submission_files WHERE submission_id = '${subA}' AND kind <> 'title_page' AND metadata_scrubbed_at IS NULL`);
    const titlePage = sql(`SELECT public_id FROM submission_files WHERE submission_id = '${subA}' AND kind = 'title_page' LIMIT 1`);
    const refused = await apiAs(page, `/reviewer/assignments/${assignment}/files/${titlePage}/url`);
    if (refused.status !== 403) throw new Error(`title page: ${refused.status}, expected 403`);
    return `${files.length} files listed (${files.map((f) => f.kind).join(', ')}); ${unscrubbed} unreleased; title page 403`;
  });

  await step(F, 'a file withheld until it is scrubbed is refused (403), then served', page, async () => {
    const fig = files.find((f) => f.kind === 'figure') ?? files[0]!;
    const before = sql(`SELECT metadata_scrubbed_at FROM submission_files WHERE public_id = '${fig.id}'`);
    sql(`UPDATE submission_files SET metadata_scrubbed_at = NULL WHERE public_id = '${fig.id}'`);
    try {
      const refused = await apiAs(page, `/reviewer/assignments/${assignment}/files/${fig.id}/url`);
      if (refused.status !== 403) throw new Error(`unscrubbed file: ${refused.status}, expected 403`);
    } finally {
      sql(`UPDATE submission_files SET metadata_scrubbed_at = '${before}' WHERE public_id = '${fig.id}'`);
    }
    const ok = await apiAs(page, `/reviewer/assignments/${assignment}/files/${fig.id}/url`);
    if (ok.status !== 200) throw new Error(`scrubbed file: ${ok.status}`);
    return 'unscrubbed 403, scrubbed 200';
  });

  await step(F, 'download the manuscript: no author in its document properties', page, async () => {
    const ms = files.find((f) => f.kind === 'manuscript_anonymised')!;
    const signed = (await apiAs(page, `/reviewer/assignments/${assignment}/files/${ms.id}/url`)).json as { url: string };
    const buf = Buffer.from(await (await fetch(signed.url)).arrayBuffer());
    if (buf.subarray(0, 2).toString() !== 'PK') throw new Error('not a .docx');
    const core = zipEntry(buf, 'docProps/core.xml') ?? '';
    if (/<dc:creator>[^<]+<|<cp:lastModifiedBy>[^<]+</.test(core)) throw new Error(`core.xml still names someone: ${core.slice(0, 200)}`);
    return `${buf.length} bytes; docProps/core.xml ${core ? 'has no creator' : 'removed'}`;
  });

  await step(F, 'submit the review: scores, recommendation, attachment', page, async () => {
    await page.goto(`${WEB}/reviews/${assignment}`);
    // The attachment is renamed neutrally, so its file name cannot identify the reviewer.
    if (!(await page.getByText(/review-attachment-round-1\.pdf/).isVisible())) {
      await page.getByLabel('File (.pdf or .docx)').setInputFiles(resolve(__dirname, '../e2e/fixtures/proof.pdf'));
      await page.getByRole('button', { name: 'Attach' }).click();
    }
    await expect(page.getByText(/review-attachment-round-1\.pdf/)).toBeVisible();
    for (const score of ['Originality', 'design', 'Statistics', 'Conclusions', 'Clarity']) {
      await page.getByLabel(new RegExp(`${score}.*\\(1 = poor, 5 = excellent\\)`, 'i')).selectOption('4');
    }
    await page.getByLabel(/^Recommendation/).selectOption('minor_revision');
    await page.getByLabel(/Comments for the author/).fill('A sound study. Please report the soil moisture at sowing and justify the irrigation thresholds.');
    await page.getByLabel(/Confidential comments for the editor/).fill('Walk reviewer: I know the group by reputation only; no conflict.');
    await page.getByRole('button', { name: 'Submit report' }).click();
    await expect(page.getByRole('heading', { name: 'Your report' }).locator('..')).toContainText('Thank you');
  });
});
