import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type TestAgent from 'supertest/lib/agent';
import { createTestApp, loginAs, randomOrcid, type TestApp } from './helpers';
import { createArticle } from './publishing-fixtures';

// Phase 1R.4: the prototype's public text (migration 016), the pages that
// read settings, the R8 board mapping on the self-audit page, and the DOAJ
// export switched off under a subscription or hybrid model.

let t: TestApp;
let jm: TestAgent;
const WEB = process.env.WEB_URL!;

beforeAll(async () => {
  t = await createTestApp();
  jm = (await loginAs(t, { roles: ['journal_manager'] })).agent;
});
afterAll(async () => {
  await t.close();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const setting = (key: string, value: unknown) =>
  t.db.query(`UPDATE journal_settings SET value = $2 WHERE journal_id = (SELECT id FROM journals WHERE slug = 'jbi') AND key = $1`, [key, JSON.stringify(value)]);
const page = async (slug: string) => (await t.http().get(`/public/pages/${slug}`).expect(200)).body as { kind: string; title: string; body_markdown: string };

// A sentence from each prototype page, read from its source: the ported text
// must contain it word for word.
function prototypeSays(path: string, needle: string): string {
  const src = readFileSync(resolve(__dirname, '../../../reference/jbi-prototype/apps/web/app', path), 'utf8');
  expect(src).toContain(needle);
  return needle;
}

describe('the prototype’s text (migration 016)', () => {
  const PAGES: [slug: string, kind: string, title: string, source: string, sentence: string][] = [
    ['about', 'page', 'About the journal', 'about/page.tsx', 'is an international, multidisciplinary scholarly journal dedicated to advancing scientific knowledge'],
    ['aims-and-scope', 'page', 'Aims and scope', 'aims-and-scope/page.tsx', 'These areas are an organising framework, not separate journals.'],
    ['author-guidelines', 'page', 'Submission guidelines', 'submission-guidelines/page.tsx', 'Submission does not guarantee external review, acceptance, or publication.'],
    ['peer-review', 'policy', 'Editorial and peer-review policy', 'peer-review/page.tsx', 'Reviewer identities are not disclosed to authors.'],
    ['publication-ethics', 'policy', 'Publication ethics and research integrity', 'ethics/page.tsx', 'Any formal membership or endorsement will be claimed only after confirmation.'],
    ['licensing', 'policy', 'Copyright and licensing', 'copyright/page.tsx', 'The licence of each article is shown on its article page.'],
    ['open-access', 'policy', 'Open access and subscription', 'open-access/page.tsx', 'Any claim that open-access publication is free of charge must be supported by a confirmed funding arrangement.'],
    ['indexing', 'page', 'Indexing and abstracting', 'indexing/page.tsx', 'Registration identifiers, indexing statements, and badges are displayed only when verified.'],
    ['fees', 'policy', 'Publication fees', 'fees/page.tsx', 'Financial decisions remain separate from editorial decisions.'],
    ['privacy', 'page', 'Privacy policy', 'privacy/page.tsx', 'no advertising or tracking cookies are used.'],
    ['terms', 'page', 'Terms of use', 'terms/page.tsx', 'Applicable limitations of liability will be stated by the publisher.'],
    ['accessibility', 'page', 'Accessibility', 'accessibility/page.tsx', 'Keyboard-accessible navigation with visible focus'],
  ];

  for (const [slug, kind, title, source, sentence] of PAGES) {
    it(`${slug}: ${title}`, async () => {
      const p = await page(slug);
      expect(p).toMatchObject({ kind, title });
      expect(p.body_markdown).toContain(prototypeSays(source, sentence));
      expect(p.body_markdown).not.toMatch(/agriome/i);
      expect(p.body_markdown).not.toContain('[DRAFT');
    });
  }

  it('gives each policy DOAJ looks for its own page, from the matching section of the ethics page', async () => {
    for (const [slug, sentence] of [
      ['authorship', 'JBI may adopt the CRediT contributor-role taxonomy.'],
      ['conflicts-of-interest', 'A statement is required even when no competing interests exist.'],
      ['plagiarism', 'Similarity-checking tools may be used, with results evaluated in context.'],
      ['corrections-and-retractions', 'Notices explain the reason for the action and link to the affected article where possible.'],
      ['data-availability', 'Authors must provide a data availability statement.'],
      ['generative-ai', 'AI systems cannot be listed as authors.'],
      ['complaints-and-appeals', 'are assessed impartially and confidentially.'],
    ] as const) {
      const p = await page(slug);
      expect(p.kind).toBe('policy');
      expect(p.body_markdown).toContain(prototypeSays('ethics/page.tsx', sentence));
      expect(p.body_markdown).not.toContain('[DRAFT');
    }
  });

  it('keeps the enforced similarity thresholds in the plagiarism policy', async () => {
    expect((await page('plagiarism')).body_markdown).toMatch(/below 19%.*no single source above 5%/s);
  });

  it('leaves archiving marked as a draft: the prototype has no text for it', async () => {
    expect((await page('archiving')).body_markdown).toContain('[DRAFT — needs EiC approval]');
  });

  it('places the subject areas in the aims and scope text', async () => {
    expect((await page('aims-and-scope')).body_markdown).toContain('<!-- subject-areas -->');
  });

  it('lists the new policies in the site index, and each area’s sub-topics', async () => {
    const site = (await t.http().get('/public/site').expect(200)).body;
    expect(site.policies.map((p: { slug: string }) => p.slug)).toContain('open-access');
    const area = site.sections.find((s: { slug: string }) => s.slug === 'public-health-surveillance');
    expect(area.subtopics[0]).toBe('Wastewater-based epidemiology');
  });
});

// ------------------------------------------------------------- self-audit

function stubSite() {
  const real = globalThis.fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith(`${WEB}/policies/`)) return new Response('ok', { status: 200 });
      return real(input as RequestInfo, init);
    }),
  );
}

async function check(key: string): Promise<{ state: string; reason: string }> {
  stubSite();
  const res = await jm.get('/admin/compliance').expect(200);
  return res.body.checks.find((c: { key: string }) => c.key === key);
}

describe('self-audit: peer review type and publishing model', () => {
  it('passes when the policy names the review model the journal runs, and fails when it does not', async () => {
    expect(await check('peer_review_type')).toMatchObject({ state: 'pass' });
    expect((await check('peer_review_type')).reason).toContain('single-anonymised');
    await setting('review_model', 'double_blind');
    try {
      const c = await check('peer_review_type');
      expect(c.state).toBe('fail');
      expect(c.reason).toContain('double-anonymous');
    } finally {
      await setting('review_model', 'single_anonymised');
    }
  });

  it('reports whether the journal is fully open access', async () => {
    expect(await check('publishing_model')).toMatchObject({ state: 'fail', reason: 'The publishing model is still to be confirmed.' });
    await setting('publishing_model', 'hybrid');
    try {
      expect((await check('publishing_model')).reason).toContain('the DOAJ export is off');
      await setting('publishing_model', 'open_access');
      expect((await check('publishing_model')).state).toBe('pass');
    } finally {
      await setting('publishing_model', 'tbc');
    }
  });
});

describe('self-audit: editorial and advisory boards (R8)', () => {
  async function member(role_group: string, name: string, orcid: string = randomOrcid()) {
    const row = await t.db.one<{ id: string }>(
      `INSERT INTO board_members (journal_id, role_group, name, degrees, affiliation, country, orcid, visible)
       VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, $2, 'PhD', 'University of Testing', 'Pakistan', $3, true) RETURNING id`,
      [role_group, name, orcid],
    );
    return row!.id;
  }
  const ids: string[] = [];
  // Other suites leave members shown: hide them for these tests, then put
  // them back.
  let shownBefore: string[] = [];
  beforeAll(async () => {
    shownBefore = (await t.db.query<{ id: string }>('UPDATE board_members SET visible = false WHERE visible RETURNING id')).rows.map((r) => r.id);
  });
  afterAll(async () => {
    await t.db.query('UPDATE board_members SET visible = true WHERE id = ANY($1::uuid[])', [shownBefore]);
  });
  afterEach(async () => {
    await t.db.query('DELETE FROM board_members WHERE id = ANY($1::uuid[])', [ids.splice(0)]);
  });

  it('fails with no advisory board, and says how the groups are counted', async () => {
    ids.push(await member('Editor-in-Chief', 'Dr Board Chief'), await member('Managing Editor', 'Office Manager'));
    const c = await check('board_advisory_separate');
    expect(c.state).toBe('fail');
    expect(c.reason).toContain('No advisory board member is shown.');
    expect(c.reason).toContain('Editorial board: 1 (Editor-in-Chief, Deputy Editor, Associate Editor, Section Editor, Editorial Board Member)');
    expect(c.reason).toContain('Advisory board: 0 (Statistical and Methodological Advisor, Research Integrity and Ethics Advisor)');
    expect(c.reason).toContain('Staff, on neither: 1 (Managing Editor)');
  });

  it('passes with separate boards', async () => {
    ids.push(
      await member('Editor-in-Chief', 'Dr Board Chief'),
      await member('Section Editor', 'Dr Section Head'),
      await member('Statistical and Methodological Advisor', 'Prof Stats Adviser'),
      await member('Research Integrity and Ethics Advisor', 'Dr Ethics Adviser'),
    );
    const c = await check('board_advisory_separate');
    expect(c.state).toBe('pass');
    expect(c.reason).toContain('Editorial board: 2');
    expect(c.reason).toContain('Advisory board: 2');
  });

  it('fails when one person is on both, by ORCID or by name without the title', async () => {
    const orcid = randomOrcid();
    ids.push(await member('Associate Editor', 'Dr Shared Person', orcid), await member('Research Integrity and Ethics Advisor', 'Shared Person, again', orcid));
    expect(await check('board_advisory_separate')).toMatchObject({ state: 'fail' });
    await t.db.query('DELETE FROM board_members WHERE id = ANY($1::uuid[])', [ids.splice(0)]);

    ids.push(await member('Editorial Board Member', 'Prof Ayesha Khan'), await member('Statistical and Methodological Advisor', 'Dr Ayesha Khan'));
    const c = await check('board_advisory_separate');
    expect(c.state).toBe('fail');
    expect(c.reason).toMatch(/^On both boards: Dr Ayesha Khan\./);
  });

  it('asks for PhDs of the editorial board only', async () => {
    ids.push(await member('Editor-in-Chief', 'Dr Board Chief'));
    const adviser = await member('Statistical and Methodological Advisor', 'Ms Stats Adviser');
    ids.push(adviser);
    await t.db.query(`UPDATE board_members SET degrees = 'MSc' WHERE id = $1`, [adviser]);
    expect((await check('board_phd')).state).toBe('pass');
  });
});

// ------------------------------------------------------------------- DOAJ

describe('DOAJ export and the publishing model (R4)', () => {
  it('is available while the model is open access or to be confirmed, and refused (409) under subscription or hybrid', async () => {
    const a = await createArticle(t.db);
    await jm.get(`/admin/deposits/doaj-export.json?article=${a.id}`).expect(200);
    for (const model of ['subscription', 'hybrid']) {
      await setting('publishing_model', model);
      try {
        const res = await jm.get(`/admin/deposits/doaj-export.json?article=${a.id}`).expect(409);
        expect(res.body.code).toBe('doaj_not_open_access');
      } finally {
        await setting('publishing_model', 'tbc');
      }
    }
    await setting('publishing_model', 'open_access');
    try {
      await jm.get(`/admin/deposits/doaj-export.json?article=${a.id}`).expect(200);
    } finally {
      await setting('publishing_model', 'tbc');
    }
  });
});
