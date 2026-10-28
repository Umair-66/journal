import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { describe, expect, it } from 'vitest';
import type { CrossrefArticle } from './crossref-xml';
import { doajArticleJson } from './doaj';

// DOAJ article metadata, validated against the vendored IncomingAPIArticle
// schema (packages/shared/schemas/doaj). Export only: nothing is uploaded.

const schema = JSON.parse(
  readFileSync(join(dirname(require.resolve('@agriome/shared/package.json')), 'schemas', 'doaj', 'incoming-article.schema.json'), 'utf8'),
) as object;
const ajv = new Ajv({ allErrors: true });
addFormats(ajv);
const validate = ajv.compile(schema);

const article: CrossrefArticle & { keywords: string[] } = {
  doi: '10.XXXXX/agriome.v1i1.1',
  resourceUrl: 'https://agriome.org/articles/agriome.v1i1.1',
  title: 'Heat tolerance loci in wheat',
  abstract: 'We mapped heat tolerance loci across 300 landraces.',
  contributors: [
    { given_name: 'Ayesha', family_name: 'Malik', affiliation: 'UAF', orcid: '0000-0002-1825-0097' },
    { given_name: 'Bilal', family_name: 'Ahmed', affiliation: null, orcid: null },
  ],
  publishedAt: new Date('2026-09-01T00:00:00Z'),
  volume: 1,
  issue: 2,
  issueDoi: null,
  issueUrl: null,
  firstPage: 3,
  lastPage: 14,
  licence: 'CC BY 4.0',
  keywords: ['wheat', 'heat', 'GWAS', 'QTL', 'landraces', 'Pakistan', 'drought'],
};
const journal = { issnOnline: '0000-0000', issnPrint: '0000-0000' };

describe('DOAJ article export', () => {
  it('validates against the DOAJ IncomingAPIArticle schema', () => {
    const json = doajArticleJson(article, journal);
    expect(validate(json), JSON.stringify(validate.errors)).toBe(true);
  });

  it('maps DOI, ISSN, authors with ORCID URLs, pages, date and a full-text link; at most six keywords', () => {
    const { bibjson } = doajArticleJson(article, journal);
    expect(bibjson.identifier).toEqual([
      { id: '10.XXXXX/agriome.v1i1.1', type: 'doi' },
      { id: '0000-0000', type: 'eissn' },
    ]);
    expect(bibjson.author).toEqual([
      { name: 'Ayesha Malik', affiliation: 'UAF', orcid_id: 'https://orcid.org/0000-0002-1825-0097' },
      { name: 'Bilal Ahmed' },
    ]);
    expect(bibjson.journal).toEqual({ language: ['EN'], volume: '1', number: '2', start_page: '3', end_page: '14' });
    expect(bibjson.keywords).toHaveLength(6);
    expect([bibjson.month, bibjson.year]).toEqual(['9', '2026']);
    expect(bibjson.link).toEqual([{ type: 'fulltext', url: 'https://agriome.org/articles/agriome.v1i1.1', content_type: 'text/html' }]);
  });

  it('the schema refuses a record DOAJ would refuse: no ISSN, no title, a bare ORCID', () => {
    const json = doajArticleJson(article, journal);
    expect(validate({ bibjson: { ...json.bibjson, identifier: [{ id: json.bibjson.identifier[0]!.id, type: 'doi' }] } })).toBe(false);
    expect(validate({ bibjson: { ...json.bibjson, title: '' } })).toBe(false);
    expect(validate({ bibjson: { ...json.bibjson, author: [{ name: 'A B', orcid_id: '0000-0002-1825-0097' }] } })).toBe(false);
  });
});
