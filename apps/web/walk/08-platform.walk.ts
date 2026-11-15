import { chromium, expect, test, type Browser } from '@playwright/test';
import { request as httpRequest } from 'node:http';
import { as, local, mail, PASS, save, seed, sql, state, step, WEB } from './walk';

// The api from inside a page on the journal's own domain: the browser's
// resolver, cookies and origin, exactly as the site's own script calls it.
async function inPage(page: import('@playwright/test').Page, path: string): Promise<{ status: number; json: unknown }> {
  return page.evaluate(async (p) => {
    const res = await fetch(`/api${p}`, { headers: { 'x-jbi-csrf': '1' }, credentials: 'same-origin' });
    return { status: res.status, json: res.headers.get('content-type')?.includes('json') ? await res.json() : null };
  }, path);
}

// The api, asked as a journal's own domain would ask it (fetch drops Host).
function byHost(host: string, path: string): Promise<{ status: number; body: string }> {
  return new Promise((ok, fail) => {
    const req = httpRequest({ host: 'localhost', port: 4000, path, headers: { host } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => ok({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', fail);
    req.end();
  });
}

// Flow 8: the platform owner creates a third journal with its own domain and
// subject areas; its owner sets it up; it opens by its own host; journal A's
// data is invisible on it (pages and api); /start self-service; billing in
// manual mode.
const F = '8-platform';
const RUN = Date.now().toString(36);
const SLUG = `soil-walk-${RUN}`;
const DOMAIN = `soil-${RUN}.example`;
const OWNER = `owner.soil.${RUN}@example.org`;

test('platform', async () => {
  // Chrome resolves the journal's own domain (and *.localhost) to this machine.
  const browser: Browser = await chromium.launch({ channel: 'chrome', headless: true, args: [`--host-resolver-rules=MAP ${DOMAIN} 127.0.0.1`] });
  const s = seed();
  const { subA, slug: jbiArticle } = state<{ subA: string; slug: string }>();
  let pa = await (await browser.newContext()).newPage();

  await step(F, 'sign in at /platform with passphrase and TOTP', pa, async () => {
    pa = await as(browser, s.platform);
    await pa.goto(`${WEB}/platform`);
    await expect(pa.getByRole('heading', { name: 'Platform', level: 1 })).toBeVisible();
    await expect(pa.getByText('Monthly recurring revenue')).toBeVisible();
  });

  await step(F, 'create a third journal', pa, async () => {
    await pa.goto(`${WEB}/platform/journals`);
    await pa.getByRole('button', { name: 'Create a journal…' }).click();
    await pa.getByLabel('Name', { exact: true }).fill(`Journal of Soil Walks ${RUN}`);
    await pa.getByLabel('Address').fill(SLUG);
    await pa.getByLabel('Short code').fill(`JSW${RUN.slice(-3).toUpperCase().replace(/[^A-Z0-9]/g, 'X')}`.slice(0, 8));
    await pa.getByLabel('Owner’s email').fill(OWNER);
    await pa.getByLabel('Owner’s given name').fill('Sadia');
    await pa.getByLabel('Owner’s family name').fill('Soil');
    await pa.getByRole('button', { name: 'Create a journal', exact: true }).click();
    await expect(pa.getByText('Done.')).toBeVisible();
    await pa.reload();
    await expect(pa.getByRole('link', { name: new RegExp(`Journal of Soil Walks ${RUN}`) })).toBeVisible();
    save({ third: { slug: SLUG, domain: DOMAIN, owner: OWNER } });
  });

  await step(F, 'give it its own domain (and see the DNS record to create)', pa, async () => {
    await pa.goto(`${WEB}/platform/journals/${SLUG}`);
    const domains = pa.getByRole('heading', { name: 'Domains' }).locator('..');
    await domains.getByRole('button', { name: 'Add a domain…' }).click();
    await domains.getByLabel('Domain').fill(DOMAIN);
    await domains.getByRole('button', { name: 'Add a domain', exact: true }).click();
    await pa.reload();
    await expect(pa.getByText(DOMAIN).first()).toBeVisible();
  });

  const third = await (await browser.newContext()).newPage();
  await step(F, 'the owner sets a password from the welcome mail', third, async () => {
    const m = await mail(OWNER, 'is ready to set up');
    await third.goto(local(m.link));
    await third.getByLabel(/New password|Password/).first().fill(PASS);
    await third.getByRole('button', { name: /password/i }).click();
    await expect(third.getByText(/Password changed/)).toBeVisible();
  });

  let owner = third;
  await step(F, 'the owner signs in on the journal’s own domain; setup checklist', third, async () => {
    owner = await as(browser, OWNER, { host: DOMAIN });
    await owner.goto(`http://${DOMAIN}:3000/admin`);
    await expect(owner.getByTestId('setup-checklist')).toBeVisible();
  });

  await step(F, 'the owner adds its subject areas', owner, async () => {
    for (const [slug, title] of [['soil-biology', 'Soil biology'], ['soil-chemistry', 'Soil chemistry']] as const) {
      await owner.goto(`http://${DOMAIN}:3000/admin/config?tab=sections`);
      await owner.getByRole('button', { name: 'Add a section…' }).click();
      const form = owner.locator('form').filter({ has: owner.getByLabel('Slug (a-z, 0-9, -)') });
      await form.getByLabel('Slug (a-z, 0-9, -)').fill(slug);
      await form.getByLabel('Title').fill(title);
      await form.getByLabel('Abbreviation').fill(title.split(' ')[1]!.slice(0, 4).toUpperCase());
      await form.getByLabel('Scope').fill(`Research on ${title.toLowerCase()}.`);
      await form.getByLabel(/Justification/).fill('Setting up the journal.');
      await form.getByRole('button', { name: 'Add a section' }).click();
      await expect(form.getByText('Done.')).toBeVisible();
    }
    const site = await inPage(owner, '/public/site');
    return `sections: ${(site.json as { sections: { title: string }[] }).sections.map((x) => x.title).join(', ')}`;
  });

  const reader = await (await browser.newContext()).newPage();
  await step(F, 'its public site opens by its own host, with its own name', reader, async () => {
    await reader.goto(`http://${DOMAIN}:3000/`);
    await expect(reader.getByRole('heading', { level: 1 })).toHaveText(`Journal of Soil Walks ${RUN}`);
    const body = await reader.locator('body').innerText();
    if (body.includes('Bioscience Integration')) throw new Error('JBI’s name on the third journal’s site');
    await reader.goto(`http://${DOMAIN}:3000/about/aims-and-scope`);
    await expect(reader.getByText('Soil biology').first()).toBeVisible();
  });

  await step(F, 'isolation: JBI’s article and submission are invisible on it (pages and api)', reader, async () => {
    const page = await reader.goto(`http://${DOMAIN}:3000/articles/${jbiArticle}`);
    if (page?.status() !== 404) throw new Error(`JBI article on the third journal: ${page?.status()}`);
    const api = await byHost(DOMAIN, `/public/articles/${jbiArticle}`);
    if (api.status !== 404) throw new Error(`api by Host: ${api.status}`);
    const own = await byHost('agriome.org', `/public/articles/${jbiArticle}`);
    if (own.status !== 200) throw new Error(`control: JBI's own host answers ${own.status}`);
    const search = await byHost(DOMAIN, '/public/search?q=chickpea');
    if (JSON.parse(search.body).length) throw new Error('search finds JBI articles');
    const oai = await byHost(DOMAIN, '/oai?verb=ListIdentifiers&metadataPrefix=oai_dc');
    if (oai.body.includes(jbiArticle)) throw new Error('OAI lists JBI records');
    const sub = await inPage(owner, `/admin/submissions/${subA}`);
    if (sub.status !== 404) throw new Error(`owner reaches JBI's submission: ${sub.status}`);
    const list = (await inPage(owner, '/admin/submissions')).json as unknown[];
    if (list.length) throw new Error(`owner lists ${list.length} submissions`);
    // And the other way: JBI's admin cannot reach the third journal's admin.
    const jbiAdmin = await as(browser, s.admin);
    await jbiAdmin.goto(`http://${DOMAIN}:3000/`);
    const cross = await inPage(jbiAdmin, '/admin/users');
    if (cross.status !== 401 && cross.status !== 403) throw new Error(`JBI admin on the third journal: ${cross.status}`);
    return 'article 404, api 404 by Host, search empty, OAI without JBI records, submission 404, list empty, JBI admin 401 on its host';
  });

  await step(F, 'billing page in manual mode; the owner changes plan', owner, async () => {
    await owner.goto(`http://${DOMAIN}:3000/admin/billing`);
    await expect(owner.getByText(/arranged with the platform administrator/)).toBeVisible();
    await owner.getByLabel('Plan').selectOption('standard');
    await owner.getByRole('button', { name: 'Change plan' }).click();
    await expect(owner.getByText('The plan is changed.')).toBeVisible();
    const plan = sql(`SELECT plan FROM journals WHERE slug = '${SLUG}'`);
    if (plan !== 'standard') throw new Error(`plan is ${plan}`);
  });

  const visitor = await (await browser.newContext()).newPage();
  const startEmail = `founder.${RUN}@example.org`;
  await step(F, '/start: self-service sign-up', visitor, async () => {
    await visitor.goto(`${WEB}/start`);
    await visitor.getByLabel('Journal name').fill(`Journal of Walk Signups ${RUN}`);
    await visitor.getByLabel('Address').fill(`signup-${RUN}`);
    await visitor.getByLabel('Your email').fill(startEmail);
    await visitor.getByLabel('Given name').fill('Faraz');
    await visitor.getByLabel('Family name').fill('Founder');
    await visitor.getByRole('button', { name: 'Create the journal' }).click();
    await expect(visitor.getByText(/Your journal is created/)).toBeVisible();
  });

  await step(F, '/start: the emailed link sets a password and lands in its /admin', visitor, async () => {
    const m = await mail(startEmail, 'is ready to set up');
    await visitor.goto(local(m.link));
    await visitor.getByLabel(/New password|Password/).first().fill(PASS);
    await visitor.getByRole('button', { name: /password/i }).click();
    // The link in the confirmation (the header has a "Sign in" link too).
    await visitor.getByText('Password changed').getByRole('link', { name: 'Sign in' }).click();
    await visitor.getByLabel('Email').fill(startEmail);
    await visitor.getByLabel('Password').fill(PASS);
    await visitor.getByRole('button', { name: 'Sign in' }).click();
    await visitor.waitForURL(/\/mfa/);
    await visitor.getByRole('button', { name: 'Set up an authenticator app' }).click();
    const secret = (await visitor.locator('code').first().textContent())!.trim();
    const { totp } = await import('../e2e/helpers');
    await visitor.getByLabel('6-digit code').fill(totp(secret));
    await visitor.getByRole('button', { name: /Turn on two-factor authentication/ }).click();
    await visitor.waitForURL(/\/admin/);
    await expect(visitor.getByTestId('setup-checklist')).toBeVisible();
    await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Administration');
  });

  await browser.close();
});
