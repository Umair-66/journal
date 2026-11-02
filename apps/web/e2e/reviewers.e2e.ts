import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { ApiSession, at, card, createUser, mailCount, mailLink, orcid, signIn, signInStaff, upload, WEB } from './helpers';

// DELIVERY_PLAN 5, end-to-end:
//  - a reviewer declines, and a replacement is invited;
//  - an admin suspends a reviewer mid-review: their session dies, and the
//    assignment can be reassigned.
// The submission is set up through the api; the reviewer, editor and admin
// steps are done in the browser. (Reminders on an advanced clock are tested
// in apps/api/test/editorial.spec.ts with an injected clock; a browser
// cannot move the server's clock.)

test.describe.configure({ mode: 'serial' });

const fixture = (name: string) => resolve(__dirname, 'fixtures', name);
const INTEREST = `rust-e2e-${Date.now().toString(36)}`;
const people = { jm: at('jm'), se: at('se2'), author: at('author2'), rA: at('ra'), rB: at('rb'), rC: at('rc'), rD: at('rd') };
const secrets: Record<string, string> = {};
let submissionId = '';
let browser: Browser;

async function page(email?: string, staff = false): Promise<Page> {
  const p = await (await browser.newContext()).newPage();
  if (email && staff) secrets[email] = await signInStaff(p, email, secrets[email]);
  else if (email) await signIn(p, email);
  return p;
}

test.beforeAll(async ({ browser: b }) => {
  browser = b;
  createUser(people.jm, 'Manager', ['journal_manager']);
  createUser(people.se, 'Section-Two', ['section_editor'], ['--section', 'microbiology-infectious-diseases']);
  createUser(people.author, 'Author-Two', ['author']);
  for (const [k, name] of [['rA', 'Reviewer-A'], ['rB', 'Reviewer-B'], ['rC', 'Reviewer-C'], ['rD', 'Reviewer-D']] as const) {
    createUser(people[k], name, ['reviewer'], ['--interests', INTEREST]);
  }

  // A submitted manuscript, screened and with two invitations (A and B).
  const author = await new ApiSession().login(people.author);
  const sections = await author.call<{ id: number; slug: string; subtopics: string[] }[]>('GET', '/sections');
  const area = sections.find((s) => s.slug === 'microbiology-infectious-diseases')!;
  const { id } = await author.call<{ id: string }>('POST', '/submissions', { section_id: area.id, subtopic: area.subtopics[0], article_type: 'research_article' });
  await author.call('PUT', `/submissions/${id}/metadata`, {
    title: `Stem rust surveillance in demonstration plots (${INTEREST})`,
    abstract: 'Rust incidence was surveyed across demonstration plots with replicated sampling.',
    keywords: ['rust', 'surveillance', 'wheat'],
    contributors: [{ given_name: 'E2E', family_name: 'Author-Two', email: people.author, affiliation: 'E2E Institute', country: 'PK', orcid: orcid(), is_corresponding: true }],
  });
  const form = (file: string, name: string, kind: string) => upload(readFileSync(fixture(file)), name, { kind });
  await author.call('POST', `/submissions/${id}/files`, undefined, form('manuscript.docx', 'manuscript.docx', 'manuscript_anonymised'));
  await author.call('POST', `/submissions/${id}/files`, undefined, form('title-page.pdf', 'title-page.pdf', 'title_page'));
  await author.call('PUT', `/submissions/${id}/declarations`, {
    cover_letter: 'Please consider it.', conflict_statement: 'None declared.', funding_statement: 'None.',
    data_statement: 'On request.', ethics_approval: 'Not applicable.', biosafety_approval: 'Not applicable.', ai_disclosure: 'None.',
  });
  const items = await author.call<{ key: string }[]>('GET', '/public/checklist');
  await author.call('POST', `/submissions/${id}/submit`, { checklist: Object.fromEntries(items.map((i) => [i.key, true])) });
  submissionId = id;

  const se = await new ApiSession().login(people.se);
  secrets[people.se] = se.secret!;
  await se.call('PUT', `/editorial/submissions/${id}/similarity`, { total: 6, max_source: 1 });
  await se.call('POST', `/editorial/submissions/${id}/send-to-review`);
  const found = await se.call<{ id: string; email: string }[]>('GET', `/editorial/submissions/${id}/reviewers?q=${encodeURIComponent(INTEREST)}`);
  for (const email of [people.rA, people.rB]) {
    await se.call('POST', `/editorial/submissions/${id}/assignments`, { reviewer_id: found.find((c) => c.email === email)!.id });
  }
});

async function inviteFromEditor(name: string) {
  const editor = await page(people.se, true);
  await editor.goto(`${WEB}/editorial/submissions/${submissionId}`);
  const reviewers = card(editor, 'Reviewers');
  await reviewers.getByLabel('Interest or name').fill(INTEREST);
  await reviewers.getByRole('button', { name: 'Search' }).click();
  const row = reviewers.getByRole('row', { name: new RegExp(name) }).last();
  await row.getByRole('button', { name: 'Invite' }).click();
  await expect(row.getByText('Invited')).toBeVisible();
  return editor;
}

test('a reviewer declines with a reason, and the editor invites a replacement', async () => {
  const reviewer = await page(people.rA);
  await reviewer.goto((await mailLink(people.rA, 'Invitation to review')).replace(/^https?:\/\/[^/]+/, WEB));
  await reviewer.getByRole('button', { name: 'Decline' }).click();
  await reviewer.getByLabel('Reason').fill('Outside my expertise: I work on leaf rust, not stem rust.');
  await reviewer.getByRole('button', { name: 'Decline invitation' }).click();
  await expect(reviewer.getByText(/declined/i).first()).toBeVisible();

  const editor = await inviteFromEditor('Reviewer-C');
  const declined = card(editor, 'Reviewers').getByRole('row', { name: /Reviewer-A/ }).first();
  await expect(declined).toContainText(/declined/i);
  await expect(declined).toContainText('Outside my expertise');
  await expect.poll(() => mailCount(people.rC, 'Invitation to review')).toBe(1);
});

test('an admin suspends a reviewer mid-review: the session dies, and the assignment is reassigned', async () => {
  // Reviewer B accepts and starts work.
  const reviewer = await page(people.rB);
  await reviewer.goto((await mailLink(people.rB, 'Invitation to review')).replace(/^https?:\/\/[^/]+/, WEB));
  await reviewer.getByRole('button', { name: /Accept — I will review/ }).click();
  await expect(card(reviewer, 'Your report')).toBeVisible();

  // The Journal Manager suspends B from the admin portal.
  const jm = new ApiSession();
  await jm.login(people.jm, secrets[people.jm]);
  secrets[people.jm] = jm.secret!;
  const found = await jm.call<{ id: string; email: string }[]>('GET', `/admin/users?q=${encodeURIComponent(people.rB)}`);
  const user = found.find((u) => u.email === people.rB);
  const admin = await page(people.jm, true);
  await admin.goto(`${WEB}/admin/users/${user!.id}`);
  const account = admin.getByRole('heading', { name: 'Account', exact: true }).locator('..');
  await account.getByRole('button', { name: 'Suspend' }).click();
  await account.getByLabel(/Justification/).fill('Suspended pending an integrity inquiry (browser test).');
  await account.getByRole('checkbox', { name: /ends every session/ }).check();
  await account.getByRole('button', { name: 'Suspend' }).click();
  await expect(account.getByRole('button', { name: 'Reactivate' })).toBeVisible();

  // B's open session is gone, and B cannot sign in again.
  await reviewer.goto(`${WEB}/reviews`);
  await expect(reviewer).toHaveURL(/\/login/);
  await reviewer.getByLabel('Email').fill(people.rB);
  await reviewer.getByLabel('Password').fill('browser test passphrase for jbi');
  await reviewer.getByRole('button', { name: 'Sign in' }).click();
  await expect(reviewer).toHaveURL(/\/login/);

  // The editor cancels B's assignment and invites D in their place.
  const editor = await page(people.se, true);
  await editor.goto(`${WEB}/editorial/submissions/${submissionId}`);
  editor.once('dialog', (d) => d.accept('Reviewer suspended.'));
  await card(editor, 'Reviewers').getByRole('row', { name: /Reviewer-B/ }).first().getByRole('button', { name: 'Cancel' }).click();
  await expect(card(editor, 'Reviewers').getByRole('row', { name: /Reviewer-B/ }).first()).toContainText(/cancelled/i);
  await inviteFromEditor('Reviewer-D');
  await expect.poll(() => mailCount(people.rD, 'Invitation to review')).toBe(1);
});
