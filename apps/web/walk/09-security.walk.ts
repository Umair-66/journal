import { expect, test } from '@playwright/test';
import { apiAs, as, seed, sql, state, step, WEB } from './walk';

// Flow 9: security spot checks, as each role would try them.
const F = '9-security';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('security', async ({ browser }) => {
  const s = seed();
  const { subA, subB, author, newReviewer, issueId } = state<{
    subA: string; subB: string; author: { email: string }; newReviewer: { email: string }; issueId: string;
  }>();

  const authorPage = await as(browser, author.email);
  await step(F, 'an author on editor and admin pages is turned away', authorPage, async () => {
    const seen: string[] = [];
    for (const path of [`/editorial/submissions/${subA}`, '/editorial', '/admin', '/admin/users', '/production', '/platform']) {
      await authorPage.goto(`${WEB}${path}`);
      const url = new URL(authorPage.url()).pathname;
      if (url === path) throw new Error(`${path} rendered for an author`);
      seen.push(`${path} → ${url}`);
    }
    await authorPage.goto(`${WEB}/editorial/submissions/${subA}`);
    return seen.join('; ');
  });

  await step(F, 'an author on editor and admin api routes gets 403', authorPage, async () => {
    const out: string[] = [];
    for (const [method, path, body] of [
      ['GET', '/editorial/queue', undefined],
      ['GET', `/editorial/submissions/${subA}`, undefined],
      ['POST', `/editorial/submissions/${subA}/notes`, { body: 'x' }],
      ['POST', `/editorial/submissions/${subA}/decisions`, { decision: 'accept', letter_to_author: 'x' }],
      ['GET', `/editorial/submissions/${subA}/audit-export.pdf`, undefined],
      ['GET', '/admin/users', undefined],
      ['POST', `/admin/issues/${issueId}/publish`, { justification: 'An author trying to publish.' }],
      ['GET', '/platform/journals', undefined],
    ] as const) {
      const res = await apiAs(authorPage, path, { method, body });
      if (res.status !== 403) throw new Error(`${method} ${path} answered ${res.status}`);
      out.push(`${method} ${path} 403`);
    }
    return out.join('; ');
  });

  await step(F, 'an author cannot reach another author’s submission', authorPage, async () => {
    const other = sql(`SELECT s.id FROM submissions s JOIN users u ON u.id = s.submitter_id WHERE u.email = '${s.author}' LIMIT 1`);
    const res = await apiAs(authorPage, `/submissions/${other}`);
    if (res.status !== 403) throw new Error(`answered ${res.status}`);
    return `GET /submissions/<seed author's> 403`;
  });

  const reviewer = await as(browser, s.reviewer);
  await step(F, 'a reviewer cannot open another reviewer’s assignment', reviewer, async () => {
    const theirs = sql(`SELECT a.public_id FROM review_assignments a JOIN users u ON u.id = a.reviewer_id WHERE u.email = '${newReviewer.email}' LIMIT 1`);
    const api = await apiAs(reviewer, `/reviewer/assignments/${theirs}`);
    if (api.status !== 403 && api.status !== 404) throw new Error(`api answered ${api.status}`);
    await reviewer.goto(`${WEB}/reviews/${theirs}`);
    const body = await reviewer.locator('body').innerText();
    if (/Your report/.test(body) && /Stomatal/.test(body)) throw new Error('the page rendered the assignment');
    return `api ${api.status}; page → ${new URL(reviewer.url()).pathname}`;
  });

  await step(F, 'a reviewer cannot reach the editor’s view or the author’s view', reviewer, async () => {
    for (const path of [`/editorial/submissions/${subA}`, `/submissions/${subA}`]) {
      const res = await apiAs(reviewer, path);
      if (res.status !== 403) throw new Error(`${path} answered ${res.status}`);
    }
  });

  await step(F, 'only UUIDs (or public slugs) in workflow URLs', authorPage, async () => {
    for (const id of [subA, subB, issueId]) if (!UUID.test(id)) throw new Error(`not a v4 UUID: ${id}`);
    const assignment = state<{ assignment: string }>().assignment as string;
    if (!UUID.test(assignment)) throw new Error(`assignment id ${assignment}`);
    // Every link on the author's pages that names a record uses a UUID.
    await authorPage.goto(`${WEB}/journal`);
    const hrefs = await authorPage.locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
    const numeric = hrefs.filter((h) => /\/(submissions|reviews|production|editorial\/submissions|admin\/users|admin\/issues)\/\d+(\/|$|\?)/.test(h));
    if (numeric.length) throw new Error(`numeric ids in links: ${numeric.join(', ')}`);
    const seq = await apiAs(authorPage, `/submissions/1`);
    if (seq.status !== 400) throw new Error(`/submissions/1 answered ${seq.status}, expected 400 (not a UUID)`);
    return `submission, review and issue ids are v4 UUIDs; ${hrefs.length} links checked; /submissions/1 → 400`;
  });

  await step(F, 'audit_events refuses UPDATE and DELETE in the database', null, async () => {
    const tryIt = (q: string) => {
      try {
        sql(q);
        return 'allowed';
      } catch (e) {
        return String((e as { stderr?: string }).stderr ?? (e as Error).message);
      }
    };
    const up = tryIt(`UPDATE audit_events SET action = 'tampered' WHERE id = (SELECT max(id) FROM audit_events)`);
    const del = tryIt(`DELETE FROM audit_events WHERE id = (SELECT max(id) FROM audit_events)`);
    if (!/append-only/.test(up)) throw new Error(`UPDATE: ${up}`);
    if (!/append-only/.test(del)) throw new Error(`DELETE: ${del}`);
    return 'UPDATE and DELETE both rejected: "audit_events is append-only"';
  });

  await step(F, 'signed out, workflow api routes answer 401', null, async () => {
    for (const path of ['/submissions', '/editorial/queue', '/reviewer/assignments', '/admin/users', '/platform/journals']) {
      const res = await fetch(`${WEB}/api${path}`);
      if (res.status !== 401) throw new Error(`${path} answered ${res.status}`);
    }
  });

  await expect(authorPage).toBeTruthy();
});
