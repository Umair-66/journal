import { describe, expect, it } from 'vitest';
import { citationKey, citeApa, citeBibtex, citeRis, type CitationInput } from './citation';

const base: CitationInput = {
  title: 'Heat tolerance loci in wheat',
  authors: [
    { given_name: 'Ayesha', family_name: 'Malik' },
    { given_name: 'Muhammad Ali', family_name: 'Khan' },
    { given_name: 'Jean-Paul', family_name: 'Dubois' },
  ],
  year: 2026,
  journal: 'Test Journal of Biosciences',
  volume: 1,
  issue: 2,
  first_page: 11,
  last_page: 24,
  doi: '10.5555/test.v1i2.3',
  url: 'https://journal.test/articles/test.v1i2.3',
  issn: '0000-0000',
  keywords: ['wheat', 'heat'],
};

describe('APA', () => {
  it('formats authors, year, title, journal, volume(issue), pages and the DOI link', () => {
    expect(citeApa(base)).toBe(
      'Malik, A., Khan, M. A., & Dubois, J.-P. (2026). Heat tolerance loci in wheat. Test Journal of Biosciences, 1(2), 11–24. https://doi.org/10.5555/test.v1i2.3',
    );
  });

  it('says advance online publication before the article has an issue', () => {
    expect(citeApa({ ...base, volume: null, issue: null, first_page: null, last_page: null })).toContain(
      'Test Journal of Biosciences. Advance online publication. https://doi.org/',
    );
  });

  it('handles one author, and more than twenty', () => {
    expect(citeApa({ ...base, authors: [base.authors[0]!] })).toMatch(/^Malik, A\. \(2026\)/);
    const many = Array.from({ length: 22 }, (_, i) => ({ given_name: 'A', family_name: `Author${i + 1}` }));
    const text = citeApa({ ...base, authors: many });
    expect(text).toContain('Author19, A., … Author22, A.');
    expect(text).not.toContain('Author20');
  });
});

describe('BibTeX', () => {
  it('builds an @article entry with escaped values and a stable key', () => {
    const entry = citeBibtex({ ...base, title: 'Yield & 50% more_heat' });
    expect(entry).toMatch(/^@article\{malik2026yield,\n/);
    expect(entry).toContain('author = {Malik, Ayesha and Khan, Muhammad Ali and Dubois, Jean-Paul}');
    expect(entry).toContain('title = {{Yield \\& 50\\% more\\_heat}}');
    expect(entry).toContain('pages = {11--24}');
    expect(entry).toContain('doi = {10.5555/test.v1i2.3}');
  });

  it('leaves out what is unknown', () => {
    const entry = citeBibtex({ ...base, volume: null, issue: null, first_page: null, last_page: null, issn: null });
    expect(entry).not.toMatch(/volume|number|pages|issn/);
  });

  it('keys on letters only', () => {
    expect(citationKey({ ...base, authors: [{ given_name: 'Ö', family_name: "O'Brien-Šafář" }], title: '3D roots' })).toBe('obriensafar2026roots');
  });
});

describe('RIS', () => {
  it('writes one tag per line with CRLF, an AU per author, a KW per keyword, ending ER', () => {
    const ris = citeRis(base);
    const lines = ris.split('\r\n');
    expect(lines[0]).toBe('TY  - JOUR');
    expect(lines.filter((l) => l.startsWith('AU  - '))).toEqual(['AU  - Malik, Ayesha', 'AU  - Khan, Muhammad Ali', 'AU  - Dubois, Jean-Paul']);
    expect(lines).toEqual(expect.arrayContaining(['PY  - 2026', 'VL  - 1', 'IS  - 2', 'SP  - 11', 'EP  - 24', 'DO  - 10.5555/test.v1i2.3', 'KW  - wheat']));
    expect(ris.endsWith('ER  - \r\n')).toBe(true);
    expect(ris).not.toMatch(/[^\r]\n/);
  });
});
