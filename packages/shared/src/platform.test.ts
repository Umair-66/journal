import { describe, expect, it } from 'vitest';
import { domainSchema, journalSlugSchema, shortCodeSchema, startJournalSchema, suggestShortCode } from './platform';
import { formatReference, REFERENCE_PATTERN } from './submission';

describe('journal identifiers (Phase 9)', () => {
  it('takes lower-case slugs, refusing reserved and malformed ones', () => {
    expect(journalSlugSchema.parse('Plant-Pathology')).toBe('plant-pathology');
    for (const bad of ['platform', 'api', 'www', 'x', '9lives', 'trailing-', 'double--hyphen', 'has space']) {
      expect(journalSlugSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('takes short codes in capitals', () => {
    expect(shortCodeSchema.parse('jpp')).toBe('JPP');
    expect(shortCodeSchema.safeParse('J').success).toBe(false);
    expect(shortCodeSchema.safeParse('1JP').success).toBe(false);
  });

  it('suggests a short code from the significant words of a name', () => {
    expect(suggestShortCode('Journal of Plant Pathology')).toBe('JPP');
    expect(suggestShortCode('Journal of Bioscience Integration')).toBe('JBI');
    expect(suggestShortCode('The Review of Soil and Water')).toBe('RSW');
    expect(shortCodeSchema.safeParse(suggestShortCode('Ecology')).success).toBe(true);
  });

  it('takes bare domain names only', () => {
    expect(domainSchema.parse('Journal.Example.ORG')).toBe('journal.example.org');
    for (const bad of ['https://journal.example.org', 'journal.example.org/path', 'localhost', 'journal', 'a..b.org', 'journal.example.org:8080']) {
      expect(domainSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('formats references with the journal’s short code', () => {
    expect(formatReference('JPP', 2026, 7)).toBe('JPP-2026-0007');
    expect(REFERENCE_PATTERN.test('JBI-2026-0119')).toBe(true);
    expect(REFERENCE_PATTERN.test('JPP2-2027-12345')).toBe(true);
    expect(REFERENCE_PATTERN.test('jbi-2026-0001')).toBe(false);
  });

  it('lets the short code be left out of the sign-up form', () => {
    const r = startJournalSchema.parse({ name: 'Journal X', slug: 'journal-x', email: 'A@B.org', given_name: 'A', family_name: 'B', plan: 'starter' });
    expect(r.short_code).toBeUndefined();
    expect(r.email).toBe('a@b.org');
  });
});
