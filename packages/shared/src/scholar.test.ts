import { describe, expect, it } from 'vitest';
import { missingScholarTags, scholarDate, scholarTags, type ScholarInput } from './scholar';

const input: ScholarInput = {
  journal_title: 'Journal of Bioscience Integration',
  title: 'Heat tolerance loci in wheat',
  authors: [{ given_name: 'Ayesha', family_name: 'Malik' }],
  published_at: '2026-09-01T10:00:00Z',
  volume: 1,
  issue: 2,
  first_page: 3,
  last_page: 9,
  doi: '10.XXXXX/jbi.v1i2.1',
  pdf_url: 'https://files.agriome.org/jbi-public/galleys/x.pdf',
  abstract_html_url: 'https://agriome.org/articles/jbi.v1i2.1',
  issn_online: '0000-0000',
  issn_print: '0000-0000',
  keywords: ['wheat', 'heat'],
};

describe('scholar tags', () => {
  it('formats dates as YYYY/MM/DD', () => {
    expect(scholarDate('2026-01-05T00:00:00Z')).toBe('2026/01/05');
  });

  it('writes authors as "Family, Given" and dedupes identical ISSNs', () => {
    const tags = scholarTags(input);
    expect(tags.filter(([n]) => n === 'citation_author')).toEqual([['citation_author', 'Malik, Ayesha']]);
    expect(tags.filter(([n]) => n === 'citation_issn')).toHaveLength(1);
    expect(scholarTags({ ...input, issn_print: '2311-0783' }).filter(([n]) => n === 'citation_issn')).toHaveLength(2);
  });

  it('is complete for a full record', () => {
    expect(missingScholarTags(input)).toEqual([]);
  });

  it('names each missing required tag', () => {
    expect(missingScholarTags({ ...input, authors: [{ given_name: '', family_name: 'Malik' }] })).toEqual(['citation_author']);
    expect(missingScholarTags({ ...input, doi: null, issn_online: null, issn_print: '' })).toEqual(['citation_issn', 'citation_doi']);
    expect(missingScholarTags({ ...input, pdf_url: 'galleys/x.pdf' })).toEqual(['citation_pdf_url (not absolute)']);
  });
});
