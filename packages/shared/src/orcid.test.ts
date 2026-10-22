import { describe, expect, it } from 'vitest';
import { orcidChecksumValid, orcidSchema } from './orcid';

describe('orcidChecksumValid', () => {
  it.each([
    '0000-0002-1825-0097', // ORCID's documented example
    '0000-0001-5109-3700',
    '0000-0002-1694-233X', // X check character
  ])('accepts %s', (orcid) => {
    expect(orcidChecksumValid(orcid)).toBe(true);
  });

  it.each(['0000-0002-1825-0098', '0000-0002-1694-2330', '1234-5678'])('rejects %s', (orcid) => {
    expect(orcidChecksumValid(orcid)).toBe(false);
  });
});

describe('orcidSchema', () => {
  it('strips an orcid.org URL prefix', () => {
    expect(orcidSchema.parse('https://orcid.org/0000-0002-1825-0097')).toBe('0000-0002-1825-0097');
  });

  it('upper-cases a lower-case x', () => {
    expect(orcidSchema.parse('0000-0002-1694-233x')).toBe('0000-0002-1694-233X');
  });

  it('rejects a bad check digit', () => {
    expect(orcidSchema.safeParse('0000-0002-1825-0098').success).toBe(false);
  });
});
