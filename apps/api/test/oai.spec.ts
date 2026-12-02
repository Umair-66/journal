import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OaiService } from '../src/oai/oai.service';
import { createTestApp, type TestApp } from './helpers';
import { createArticle } from './publishing-fixtures';

// OAI-PMH 2.0, one describe per verb. Each test parses the response and
// checks it is well-formed XML. A section of its own keeps these records
// apart from the rest of the suite's.

let t: TestApp;
let set: string;
let otherSet: string;
const articles: Awaited<ReturnType<typeof createArticle>>[] = [];
let retracted: Awaited<ReturnType<typeof createArticle>>;
let notice: { slug: string };

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', isArray: (name) => ['record', 'header', 'set', 'dc:creator', 'dc:identifier', 'dc:subject', 'dc:type', 'dc:source', 'metadataFormat'].includes(name) });

type Doc = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function oai(query: string, method: 'get' | 'post' = 'get'): Promise<{ xml: string; doc: Doc }> {
  const res =
    method === 'get' ? await t.http().get(`/oai?${query}`).expect(200) : await t.http().post('/oai').type('form').send(query).expect(200);
  expect(res.headers['content-type']).toBe('text/xml; charset=utf-8');
  expect(XMLValidator.validate(res.text)).toBe(true);
  return { xml: res.text, doc: parser.parse(res.text)['OAI-PMH'] };
}

const errorCode = (doc: Doc) => doc.error?.['@code'];

beforeAll(async () => {
  t = await createTestApp();
  const stamp = Date.now();
  set = `oai-test-${stamp}`;
  otherSet = `oai-other-${stamp}`;
  await t.db.query(`INSERT INTO sections (journal_id, slug, title, abbreviation, scope) VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 'OAI test section', 'OAI', 'Testing.'), ((SELECT id FROM journals WHERE slug = 'jbi'), $2, 'OAI other', 'OTH', 'Other.')`, [set, otherSet]);
  for (const [i, title] of ['First rice paper', 'Second wheat paper', 'Third maize paper'].entries()) {
    const a = await createArticle(t.db, {
      section: set,
      title,
      keywords: ['crops', `k${i}`],
      authors: [{ given_name: 'Amna', family_name: `Rashid${i}` }],
    });
    await t.db.query(`UPDATE articles SET published_at = $2 WHERE id = $1`, [a.id, `2020-0${i + 1}-15T10:00:00Z`]);
    articles.push(a);
  }
  await createArticle(t.db, { section: set, published: false, title: 'Unpublished' });
  await createArticle(t.db, { section: otherSet, title: 'Elsewhere' });

  // A retraction: the original is reported as deleted; the notice is a record.
  retracted = await createArticle(t.db, { section: set, title: 'Retracted paper' });
  await t.db.query(`UPDATE articles SET published_at = '2020-01-20T00:00:00Z', retracted_at = '2020-05-01T00:00:00Z' WHERE id = $1`, [retracted.id]);
  const noticeId = '55555555-5555-4555-8555-555555555555';
  await t.db.query(
    `INSERT INTO articles (journal_id, id, kind, related_article_id, title, notice_text, doi, slug, published_at)
     VALUES ((SELECT id FROM journals WHERE slug = 'jbi'), $1, 'retraction', $2, 'Retraction: Retracted paper', 'Retracted at the authors'' request.', $3, $4, '2020-05-01T00:00:01Z')`,
    [noticeId, retracted.id, `${retracted.doi}.r`, `${retracted.slug}.r`],
  );
  notice = { slug: `${retracted.slug}.r` };
});

afterAll(async () => {
  await t.close();
});

describe('protocol', () => {
  it('answers badVerb for a missing or illegal verb, with an attribute-less request element', async () => {
    for (const q of ['', 'verb=Explode', 'verb=Identify&verb=Identify']) {
      const { doc } = await oai(q);
      expect(errorCode(doc)).toBe('badVerb');
      expect(doc.request).toBe(`${process.env.WEB_URL}/oai`);
    }
  });

  it('answers badArgument for an argument the verb does not take', async () => {
    const { doc } = await oai('verb=Identify&set=x');
    expect(errorCode(doc)).toBe('badArgument');
  });

  it('accepts POST with a form body', async () => {
    const { doc } = await oai('verb=Identify', 'post');
    expect(doc.Identify.protocolVersion).toBe(2);
  });

  it('echoes the request arguments', async () => {
    const { doc } = await oai(`verb=ListIdentifiers&metadataPrefix=oai_dc&set=${set}`);
    expect(doc.request).toMatchObject({ '@verb': 'ListIdentifiers', '@metadataPrefix': 'oai_dc', '@set': set });
    expect(doc.responseDate).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });
});

describe('Identify', () => {
  it('describes the repository', async () => {
    const { doc } = await oai('verb=Identify');
    expect(doc.Identify).toMatchObject({
      repositoryName: 'Journal of Bioscience Integration',
      baseURL: `${process.env.WEB_URL}/oai`,
      protocolVersion: 2,
      deletedRecord: 'persistent',
      granularity: 'YYYY-MM-DDThh:mm:ssZ',
    });
    expect(doc.Identify.earliestDatestamp).toMatch(/Z$/);
    // The contact email is still a placeholder, which OAI-PMH rejects.
    expect(doc.Identify.adminEmail).toBe('noreply@jbi.example');
    expect(doc.Identify.description['oai-identifier'].repositoryIdentifier).toBe('jbi.example');
  });
});

describe('Identify adminEmail', () => {
  it('uses the journal contact email once a real one is set', async () => {
    await t.db.query(`UPDATE journal_settings SET value = '"editor@example.org"' WHERE key = 'contact_email'`);
    try {
      expect((await oai('verb=Identify')).doc.Identify.adminEmail).toBe('editor@example.org');
    } finally {
      await t.db.query(`UPDATE journal_settings SET value = '"[Contact email]"' WHERE key = 'contact_email'`);
    }
  });
});

describe('ListMetadataFormats', () => {
  it('offers oai_dc', async () => {
    const { doc } = await oai('verb=ListMetadataFormats');
    expect(doc.ListMetadataFormats.metadataFormat).toEqual([
      { metadataPrefix: 'oai_dc', schema: 'http://www.openarchives.org/OAI/2.0/oai_dc.xsd', metadataNamespace: 'http://www.openarchives.org/OAI/2.0/oai_dc/' },
    ]);
  });

  it('for one record, or idDoesNotExist', async () => {
    expect((await oai(`verb=ListMetadataFormats&identifier=oai:jbi.example:${articles[0]!.slug}`)).doc.ListMetadataFormats).toBeDefined();
    expect(errorCode((await oai('verb=ListMetadataFormats&identifier=oai:jbi.example:nope')).doc)).toBe('idDoesNotExist');
  });
});

describe('ListSets', () => {
  it('lists one set per section, with its scope', async () => {
    const { doc } = await oai('verb=ListSets');
    const sets = doc.ListSets.set as Doc[];
    expect(sets.map((s) => s.setSpec)).toEqual(expect.arrayContaining(['molecular-biology-genetics', 'biomedical-science-diagnostics', set]));
    expect(sets.find((s) => s.setSpec === set)!.setName).toBe('OAI test section');
  });

  it('answers badResumptionToken to a token (the list is never split)', async () => {
    expect(errorCode((await oai('verb=ListSets&resumptionToken=abc')).doc)).toBe('badResumptionToken');
  });
});

describe('ListIdentifiers', () => {
  it('lists published records in a set by datestamp, retracted ones as deleted', async () => {
    const { doc } = await oai(`verb=ListIdentifiers&metadataPrefix=oai_dc&set=${set}`);
    const headers = doc.ListIdentifiers.header as Doc[];
    expect(headers.map((h) => h.identifier)).toEqual([
      `oai:jbi.example:${articles[0]!.slug}`,
      `oai:jbi.example:${articles[1]!.slug}`,
      `oai:jbi.example:${articles[2]!.slug}`,
      `oai:jbi.example:${retracted.slug}`,
      `oai:jbi.example:${notice.slug}`,
    ]);
    const deleted = headers.find((h) => h.identifier.endsWith(retracted.slug))!;
    expect(deleted['@status']).toBe('deleted');
    expect(deleted.datestamp).toBe('2020-05-01T00:00:00Z');
    expect(headers[0]).toMatchObject({ datestamp: '2020-01-15T10:00:00Z', setSpec: set });
  });

  it('filters by from and until, at day or second granularity', async () => {
    const day = await oai(`verb=ListIdentifiers&metadataPrefix=oai_dc&set=${set}&from=2020-02-01&until=2020-03-15`);
    expect((day.doc.ListIdentifiers.header as Doc[]).map((h) => h.identifier)).toEqual([
      `oai:jbi.example:${articles[1]!.slug}`,
      `oai:jbi.example:${articles[2]!.slug}`,
    ]);
    const second = await oai(`verb=ListIdentifiers&metadataPrefix=oai_dc&set=${set}&from=2020-03-15T10:00:01Z`);
    expect((second.doc.ListIdentifiers.header as Doc[]).map((h) => h.identifier)).toEqual([
      `oai:jbi.example:${retracted.slug}`,
      `oai:jbi.example:${notice.slug}`,
    ]);
  });

  it('answers noRecordsMatch, cannotDisseminateFormat and badArgument as the spec requires', async () => {
    expect(errorCode((await oai(`verb=ListIdentifiers&metadataPrefix=oai_dc&set=${set}&from=2099-01-01`)).doc)).toBe('noRecordsMatch');
    expect(errorCode((await oai('verb=ListIdentifiers&metadataPrefix=oai_dc&set=no-such-set')).doc)).toBe('noRecordsMatch');
    expect(errorCode((await oai('verb=ListIdentifiers&metadataPrefix=marcxml')).doc)).toBe('cannotDisseminateFormat');
    expect(errorCode((await oai('verb=ListIdentifiers')).doc)).toBe('badArgument');
    expect(errorCode((await oai('verb=ListIdentifiers&metadataPrefix=oai_dc&from=2030-13-01')).doc)).toBe('badArgument');
    expect(errorCode((await oai('verb=ListIdentifiers&metadataPrefix=oai_dc&from=2030-01-01&until=2030-02-01T00:00:00Z')).doc)).toBe('badArgument');
    expect(errorCode((await oai('verb=ListIdentifiers&metadataPrefix=oai_dc&from=2030-03-01&until=2030-02-01')).doc)).toBe('badArgument');
    expect(errorCode((await oai('verb=ListIdentifiers&metadataPrefix=oai_dc&set=a&set=b')).doc)).toBe('badArgument');
  });

  it('pages with resumption tokens: cursor, completeListSize, and an empty token at the end', async () => {
    const service = t.app.get(OaiService);
    service.pageSize = 2;
    try {
      const seen: string[] = [];
      let { doc } = await oai(`verb=ListIdentifiers&metadataPrefix=oai_dc&set=${set}`);
      const cursors: number[] = [];
      for (;;) {
        const list = doc.ListIdentifiers;
        seen.push(...(list.header as Doc[]).map((h) => h.identifier));
        const token = list.resumptionToken;
        expect(token['@completeListSize']).toBe('5');
        cursors.push(Number(token['@cursor']));
        const value = typeof token === 'object' ? token['#text'] : token;
        if (!value) break;
        ({ doc } = await oai(`verb=ListIdentifiers&resumptionToken=${encodeURIComponent(value)}`));
      }
      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);
      expect(cursors).toEqual([0, 2, 4]);
    } finally {
      service.pageSize = 100;
    }
  });

  it('answers badResumptionToken to a forged token, and badArgument to a token with other arguments', async () => {
    expect(errorCode((await oai('verb=ListIdentifiers&resumptionToken=not-a-token')).doc)).toBe('badResumptionToken');
    const past = Buffer.from(JSON.stringify({ o: 9999, s: set })).toString('base64url');
    expect(errorCode((await oai(`verb=ListIdentifiers&resumptionToken=${past}`)).doc)).toBe('badResumptionToken');
    expect(errorCode((await oai(`verb=ListIdentifiers&metadataPrefix=oai_dc&resumptionToken=${past}`)).doc)).toBe('badArgument');
  });
});

describe('ListRecords', () => {
  it('returns Dublin Core for each published record, a bare header for a deleted one', async () => {
    const { doc } = await oai(`verb=ListRecords&metadataPrefix=oai_dc&set=${set}`);
    const records = doc.ListRecords.record as Doc[];
    expect(records).toHaveLength(5);
    const first = records[0]!.metadata['oai_dc:dc'];
    expect(first['dc:title']).toBe('First rice paper');
    expect(first['dc:creator']).toEqual(['Rashid0, Amna']);
    expect(first['dc:subject']).toEqual(expect.arrayContaining(['crops', 'OAI test section']));
    expect(first['dc:identifier']).toEqual([`${process.env.WEB_URL}/articles/${articles[0]!.slug}`, `https://doi.org/${articles[0]!.doi}`]);
    expect(first['dc:date']).toBe('2020-01-15');
    expect(first['dc:language']).toBe('en');
    expect(first['dc:rights']).toBe('https://creativecommons.org/licenses/by/4.0/');
    expect(first['dc:publisher']).toBe('[Publisher name]');
    expect(first['dc:type']).toEqual(['Text', 'info:eu-repo/semantics/article']);

    const deleted = records.find((r) => r.header[0]['@status'] === 'deleted')!;
    expect(deleted.metadata).toBeUndefined();

    const n = records.find((r) => r.header[0].identifier.endsWith(notice.slug))!.metadata['oai_dc:dc'];
    expect(n['dc:relation']).toBe(`${process.env.WEB_URL}/articles/${retracted.slug}`);
    expect(n['dc:description']).toBe('Retracted at the authors’ request.'.replace('’', "'"));
  });

  it('never includes unpublished articles', async () => {
    const { xml } = await oai(`verb=ListRecords&metadataPrefix=oai_dc&set=${set}`);
    expect(xml).not.toContain('Unpublished');
  });
});

describe('GetRecord', () => {
  it('returns one record', async () => {
    const { doc } = await oai(`verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:jbi.example:${articles[1]!.slug}`);
    expect(doc.GetRecord.record[0].metadata['oai_dc:dc']['dc:title']).toBe('Second wheat paper');
  });

  it('returns a deleted record as a header only', async () => {
    const { doc } = await oai(`verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:jbi.example:${retracted.slug}`);
    expect(doc.GetRecord.record[0].header[0]['@status']).toBe('deleted');
    expect(doc.GetRecord.record[0].metadata).toBeUndefined();
  });

  it('answers idDoesNotExist, badArgument and cannotDisseminateFormat', async () => {
    expect(errorCode((await oai('verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:jbi.example:nope')).doc)).toBe('idDoesNotExist');
    expect(errorCode((await oai('verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:other.org:x')).doc)).toBe('idDoesNotExist');
    expect(errorCode((await oai('verb=GetRecord&metadataPrefix=oai_dc')).doc)).toBe('badArgument');
    expect(errorCode((await oai(`verb=GetRecord&metadataPrefix=mods&identifier=oai:jbi.example:${articles[0]!.slug}`)).doc)).toBe('cannotDisseminateFormat');
  });
});
