import { expect, test } from '@playwright/test';
import { save, step, WEB } from './walk';

// Flow 1: the public site, as a reader.
const F = '1-public';
const JUNK = /fetch failed|e2e|\[TEST\]|load[- ]test|Application error|Unhandled Runtime Error/i;

test('public site', async ({ browser }) => {
  const page = await (await browser.newContext()).newPage();
  const visit = async (path: string, heading?: RegExp) => {
    const res = await page.goto(`${WEB}${path}`);
    expect(res?.status(), path).toBeLessThan(400);
    if (heading) await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(heading);
    const body = await page.locator('body').innerText();
    const junk = body.match(JUNK);
    if (junk) throw new Error(`"${junk[0]}" visible on ${path}`);
  };

  for (const [path, h] of [
    ['/', /Journal of Bioscience Integration/],
    ['/about', /About/],
    ['/about/aims-and-scope', /Aims and scope/i],
    ['/about/editorial-board', /board/i],
    ['/policies', /Policies/i],
    ['/announcements', /./],
    ['/issues', /./],
    ['/search?q=wheat', /./],
  ] as const) {
    await step(F, `page ${path}`, page, () => visit(path, h));
  }

  const site = (await (await fetch(`${WEB}/api/public/site`)).json()) as { policies: { slug: string; title: string }[] };
  await step(F, 'policy list from the api', page, async () => {
    expect(site.policies.length).toBeGreaterThanOrEqual(12);
    return `${site.policies.length} policies`;
  });
  for (const p of site.policies) {
    await step(F, `policy /policies/${p.slug}`, page, () => visit(`/policies/${p.slug}`));
  }

  await step(F, 'contact form submit', page, async () => {
    await page.goto(`${WEB}/about/contact`);
    await page.getByLabel(/Your name|Name/).first().fill('Walk Reader');
    await page.getByLabel(/email/i).first().fill('reader@example.org');
    const topic = page.getByLabel(/Topic/i);
    if (await topic.count()) await topic.selectOption({ index: 1 });
    await page.getByLabel(/Message/i).fill('A question from the walk-through: how do I subscribe to new issues?');
    await page.getByRole('button', { name: /Send/i }).click();
    await expect(page.getByText(/thank you|received|sent/i).first()).toBeVisible();
  });

  // One published article: the newest in the current issue or online first.
  const home = (await (await fetch(`${WEB}/api/public/home`)).json()) as { recent: { slug: string; title: string; retracted: boolean }[] };
  const article = home.recent.find((a) => !a.retracted) ?? home.recent[0];
  save({ publicArticle: article?.slug ?? null });
  await step(F, 'article page', page, async () => {
    if (!article) throw new Error('no published article to open');
    await visit(`/articles/${article.slug}`);
    return article.slug;
  });

  await step(F, 'citation_* tags in the raw HTML', page, async () => {
    if (!article) throw new Error('no article');
    const html = await (await fetch(`${WEB}/articles/${article.slug}`)).text();
    const head = html.slice(0, html.indexOf('</head>'));
    const names = [...head.matchAll(/<meta name="(citation_[a-z_]+)"/g)].map((m) => m[1]);
    for (const required of ['citation_title', 'citation_author', 'citation_publication_date', 'citation_journal_title', 'citation_doi', 'citation_pdf_url', 'citation_abstract_html_url']) {
      if (!names.includes(required)) throw new Error(`missing ${required} in <head>`);
    }
    return `${new Set(names).size} distinct citation_* tags in <head>`;
  });

  await step(F, 'cite: APA, BibTeX, RIS', page, async () => {
    const cite = page.getByRole('heading', { name: /Cite this article/i }).locator('..');
    await expect(cite).toBeVisible();
    const text = await cite.innerText();
    if (!/\(\d{4}\)/.test(text)) throw new Error('no APA citation (year in parentheses)');
    if (!/@article\{/.test(await page.content())) throw new Error('no BibTeX entry');
    const ris = page.getByRole('link', { name: /RIS/i }).first();
    const href = await ris.getAttribute('href');
    if (!href) throw new Error('no RIS link');
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10_000 }).catch(() => null), ris.click()]);
    const body = download ? await (await import('node:fs/promises')).readFile((await download.path())!, 'utf8') : decodeURIComponent(href);
    if (!/TY {2}- JOUR/.test(body)) throw new Error('RIS has no TY  - JOUR');
    return 'APA, BibTeX and RIS present';
  });
});
