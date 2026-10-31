import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, createUser, sectionId, type TestApp } from './helpers';
import { createArticle, createIssue } from './publishing-fixtures';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

describe('public site', () => {
  it('serves placeholders for ISSN, publisher and address — never invented values', async () => {
    const res = await t.http().get('/public/site').expect(200);
    expect(res.body).toMatchObject({
      issn_online: '0000-0000',
      issn_print: '0000-0000',
      publisher_name: '[Publisher name]',
      publisher_street: '[Street address]',
      publisher_city: '[City]',
      publisher_country: 'Pakistan',
    });
    // The seven seeded sections (other suites may add their own).
    expect(res.body.sections.map((s: { slug: string }) => s.slug)).toEqual(
      expect.arrayContaining([
        'molecular-biology-genetics',
        'agricultural-plant-sciences',
        'environmental-science-sustainability',
        'microbiology-infectious-diseases',
        'biotechnology-bioengineering',
        'biomedical-science-diagnostics',
        'public-health-surveillance',
      ]),
    );
  });

  it('lists every required policy, each at its own slug', async () => {
    const res = await t.http().get('/public/site').expect(200);
    expect(res.body.policies.map((p: { slug: string }) => p.slug)).toEqual([
      'peer-review',
      'publication-ethics',
      'authorship',
      'conflicts-of-interest',
      'plagiarism',
      'corrections-and-retractions',
      'data-availability',
      'generative-ai',
      'fees',
      'open-access',
      'complaints-and-appeals',
      'licensing',
      'archiving',
    ]);
    for (const p of res.body.policies) {
      const page = await t.http().get(`/public/pages/${p.slug}`).expect(200);
      expect(page.body.kind).toBe('policy');
      expect(page.body.body_markdown.length).toBeGreaterThan(100);
    }
  });

  it('marks drafted policy text as needing EiC approval', async () => {
    // The prototype's text is approved (016); archiving is the one policy it
    // has no text for.
    const page = await t.http().get('/public/pages/archiving').expect(200);
    expect(page.body.body_markdown).toContain('[DRAFT — needs EiC approval]');
  });

  it('answers 404 for an unknown page', async () => {
    await t.http().get('/public/pages/nope').expect(404);
  });

  it('serves article types with the §2.4 limits, and the checklist', async () => {
    const types = await t.http().get('/public/article-types').expect(200);
    expect(types.body[0]).toMatchObject({ article_type: 'research_article', min_words: 4000, max_words: 7000, abstract_words: 250 });
    const checklist = await t.http().get('/public/checklist').expect(200);
    expect(checklist.body.length).toBeGreaterThan(5);
  });
});

describe('editorial board', () => {
  it('lists only editors who have consented to be listed, with affiliation and ORCID, and no email', async () => {
    const listed = await createUser(t.db, {
      roles: [{ role: 'section_editor', section_id: await sectionId(t.db, 'biomedical-science-diagnostics') }],
      family_name: 'ListedEditor',
    });
    await t.db.query(`UPDATE users SET board_listed_at = now(), degrees = 'PhD' WHERE id = $1`, [listed.id]);
    const unlisted = await createUser(t.db, { roles: ['editor_in_chief'], family_name: 'UnlistedEditor' });

    const res = await t.http().get('/public/board').expect(200);
    const names = res.body.map((m: { family_name: string }) => m.family_name);
    expect(names).toContain('ListedEditor');
    expect(names).not.toContain(unlisted.family_name);
    const member = res.body.find((m: { family_name: string }) => m.family_name === 'ListedEditor');
    expect(member).toMatchObject({ degrees: 'PhD', orcid: listed.orcid, affiliation: listed.affiliation, section: 'Biomedical Science and Molecular Diagnostics' });
    expect(JSON.stringify(res.body)).not.toContain('@');
  });
});

describe('issues and articles', () => {
  it('shows published issues with their articles in order, and hides unpublished ones', async () => {
    const issue = await createIssue(t.db, { status: 'published' });
    const second = await createArticle(t.db, { issueId: issue.id, position: 2, title: 'Second in issue' });
    const first = await createArticle(t.db, { issueId: issue.id, position: 1, title: 'First in issue' });
    await createArticle(t.db, { issueId: issue.id, position: 3, published: false, title: 'Not yet published' });
    const draftIssue = await createIssue(t.db, { status: 'in_preparation' });

    const list = await t.http().get('/public/issues').expect(200);
    const mine = list.body.find((i: { volume: number }) => i.volume === issue.volume);
    expect(mine.article_count).toBe(2);
    expect(list.body.some((i: { volume: number }) => i.volume === draftIssue.volume)).toBe(false);

    const res = await t.http().get(`/public/issues/${issue.volume}/${issue.number}`).expect(200);
    expect(res.body.articles.map((a: { slug: string }) => a.slug)).toEqual([first.slug, second.slug]);
    await t.http().get(`/public/issues/${draftIssue.volume}/1`).expect(404);
  });

  it('serves an article with abstract, authors, DOI, licence, declarations and a public PDF link — and nothing private', async () => {
    const a = await createArticle(t.db, {
      title: 'Salinity tolerance in rice',
      authors: [{ given_name: 'Hina', family_name: 'Baloch', affiliation: 'NIAB' }],
    });
    const res = await t.http().get(`/public/articles/${a.slug}`).expect(200);
    expect(res.body).toMatchObject({
      title: 'Salinity tolerance in rice',
      doi: a.doi,
      licence: 'CC BY 4.0',
      galley_url: `${process.env.PUBLIC_FILES_URL}/galleys/${a.id}.pdf`,
      authors: [expect.objectContaining({ given_name: 'Hina', family_name: 'Baloch', affiliation: 'NIAB' })],
    });
    expect(res.body.declarations.conflict_statement).toBe('None declared.');
    const json = JSON.stringify(res.body);
    expect(json).not.toContain('@example.org');
    expect(json).not.toContain(a.submissionId);
    expect(json).not.toContain(a.reference);
    expect(json).not.toContain('Cover.'); // the cover letter is never published
  });

  it('answers 404 for an unpublished article', async () => {
    const a = await createArticle(t.db, { published: false });
    await t.http().get(`/public/articles/${a.slug}`).expect(404);
  });

  it('home shows the latest issue and recent articles', async () => {
    const issue = await createIssue(t.db, { status: 'published' });
    const a = await createArticle(t.db, { issueId: issue.id });
    // Other suites publish too; make this the newest.
    await t.db.query('UPDATE articles SET published_at = now() WHERE id = $1', [a.id]);
    const res = await t.http().get('/public/home').expect(200);
    expect(res.body.recent.map((r: { slug: string }) => r.slug)).toContain(a.slug);
    expect(res.body.latest_issue).not.toBeNull();
  });
});

describe('search', () => {
  it('finds published articles by title, abstract, keyword and author name', async () => {
    const tag = `zx${Date.now()}`;
    const a = await createArticle(t.db, {
      title: `Brassica ${tag} genomics`,
      abstract: 'Rapeseed oil content under nitrogen stress.',
      keywords: ['canola', 'nitrogen'],
      authors: [{ given_name: 'Qurratulain', family_name: `Shah${tag}` }],
    });
    await createArticle(t.db, { title: `Unpublished ${tag}`, published: false });

    const by = async (q: string) =>
      (await t.http().get(`/public/search?q=${encodeURIComponent(q)}`).expect(200)).body.map((r: { slug: string }) => r.slug);

    expect(await by(tag)).toEqual([a.slug]);
    expect(await by('rapeseed nitrogen')).toContain(a.slug);
    expect(await by('canola')).toContain(a.slug);
    expect(await by(`Shah${tag}`)).toEqual([a.slug]);
    expect(await by('')).toEqual([]);
  });

  it('refuses an over-long query', async () => {
    await t.http().get(`/public/search?q=${'a'.repeat(201)}`).expect(400);
  });
});
