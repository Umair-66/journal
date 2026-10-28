import { describe, expect, it } from 'vitest';
import { parseSubmissionLog } from './clients';
import { validateCrossrefXml } from './crossref-validate';
import { crossrefDepositXml, type CrossrefArticle, type CrossrefBatch } from './crossref-xml';

// The deposit XML is validated against the vendored Crossref 5.3.1 schema —
// the same check that runs before any deposit is sent. DOIs use 10.5555,
// Crossref's documented test prefix: the journal's placeholder 10.XXXXX is
// (rightly) refused by the schema's DOI pattern, so it can never be deposited.

const batch: CrossrefBatch = {
  batchId: 'agriome-6f1c1d1e-2b0a-4a4e-9d55-1f6a2b7c8d90',
  timestamp: new Date('2026-10-28T10:00:00Z'),
  depositorName: 'Agriome',
  depositorEmail: 'noreply@agriome.org',
  registrant: '[Publisher name]',
  journalTitle: 'Agriome — Journal of Agricultural Biosciences',
  issnOnline: '0000-0000',
  issnPrint: '0000-0000',
};

const article: CrossrefArticle = {
  doi: '10.5555/agriome.v1i1.1',
  resourceUrl: 'https://agriome.org/articles/agriome.v1i1.1',
  title: 'Heat tolerance loci in wheat & barley <landraces>',
  abstract: 'We mapped heat tolerance loci across 300 landraces.',
  contributors: [
    { given_name: 'Ayesha', family_name: 'Malik', affiliation: 'University of Agriculture, Faisalabad', orcid: '0000-0002-1825-0097' },
    { given_name: 'Bilal', family_name: 'Ahmed', affiliation: null, orcid: null },
  ],
  publishedAt: new Date('2026-09-01T00:00:00Z'),
  volume: 1,
  issue: 1,
  issueDoi: '10.5555/agriome.v1i1',
  issueUrl: 'https://agriome.org/issues/1/1',
  firstPage: 1,
  lastPage: 14,
  licence: 'CC BY 4.0',
};

describe('Crossref deposit XML (schema 5.3.1)', () => {
  it('validates against the vendored XSD', async () => {
    expect(await validateCrossrefXml(crossrefDepositXml(batch, article))).toEqual([]);
  }, 60_000);

  it('validates for an online-first article with no issue or pages, and for a notice with no authors', async () => {
    const onlineFirst = { ...article, volume: null, issue: null, issueDoi: null, issueUrl: null, firstPage: null, lastPage: null };
    expect(await validateCrossrefXml(crossrefDepositXml(batch, onlineFirst))).toEqual([]);
    const notice = { ...article, doi: '10.5555/agriome.v1i1.1.r', title: 'Retraction: Heat tolerance loci', contributors: [], abstract: null };
    expect(await validateCrossrefXml(crossrefDepositXml(batch, notice))).toEqual([]);
  }, 60_000);

  it('carries the DOI, landing page, authors with ORCID, pages, licence and the batch id', () => {
    const xml = crossrefDepositXml(batch, article);
    expect(xml).toContain('<doi_batch_id>agriome-6f1c1d1e-2b0a-4a4e-9d55-1f6a2b7c8d90</doi_batch_id>');
    expect(xml).toContain('<doi>10.5555/agriome.v1i1.1</doi><resource>https://agriome.org/articles/agriome.v1i1.1</resource>');
    expect(xml).toContain('<person_name sequence="first" contributor_role="author"><given_name>Ayesha</given_name><surname>Malik</surname>');
    expect(xml).toContain('<ORCID authenticated="false">https://orcid.org/0000-0002-1825-0097</ORCID>');
    expect(xml).toContain('<pages><first_page>1</first_page><last_page>14</last_page></pages>');
    expect(xml).toContain('<ai:license_ref applies_to="vor">https://creativecommons.org/licenses/by/4.0/</ai:license_ref>');
    expect(xml).toContain('Heat tolerance loci in wheat &amp; barley &lt;landraces&gt;');
    // The placeholder ISSN, once: never an invented number.
    expect(xml.match(/<issn /g)).toHaveLength(1);
  });

  it('refuses the placeholder prefix: nothing with 10.XXXXX can be deposited', async () => {
    const errors = await validateCrossrefXml(crossrefDepositXml(batch, { ...article, doi: '10.XXXXX/agriome.v1i1.1' }));
    expect(errors.join(' ')).toContain("The value '10.XXXXX/agriome.v1i1.1' is not accepted by the pattern");
  }, 60_000);

  it('is refused by the schema when a required element is missing', async () => {
    const broken = crossrefDepositXml(batch, article).replace(/<titles>.*?<\/titles>/, '');
    const errors = await validateCrossrefXml(broken);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(' ')).toMatch(/titles|contributors|Missing child|not expected/i);
  }, 60_000);
});

describe('Crossref submission log', () => {
  it('reads success, failure and a batch still queued', () => {
    const ok = '<doi_batch_diagnostic status="completed" sp="x"><record_diagnostic status="Success"><doi>10.X/y</doi><msg>Successfully added</msg></record_diagnostic></doi_batch_diagnostic>';
    expect(parseSubmissionLog(ok)).toEqual({ state: 'success', message: 'Successfully added' });
    const bad = '<doi_batch_diagnostic status="completed"><record_diagnostic status="Failure"><doi>10.X/y</doi><msg>Invalid ISSN</msg></record_diagnostic></doi_batch_diagnostic>';
    expect(parseSubmissionLog(bad)).toEqual({ state: 'failure', message: 'Invalid ISSN' });
    expect(parseSubmissionLog('<doi_batch_diagnostic status="queued"/>').state).toBe('pending');
    expect(parseSubmissionLog('<html>not found</html>').state).toBe('pending');
  });
});
