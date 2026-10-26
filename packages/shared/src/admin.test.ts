import { describe, expect, it } from 'vitest';
import { issnValid, justified } from './admin';

describe('issnValid', () => {
  it('accepts the placeholder and real ISSNs with a correct check character', () => {
    expect(issnValid('0000-0000')).toBe(true);
    expect(issnValid('0378-5955')).toBe(true); // Hearing Research — the ISSN Centre's example
    expect(issnValid('2049-3630')).toBe(true);
  });

  it('rejects a wrong check character or shape', () => {
    expect(issnValid('0378-5954')).toBe(false);
    expect(issnValid('03785955')).toBe(false);
  });
});

describe('justification', () => {
  it('is required and must say something', () => {
    expect(justified.safeParse({}).success).toBe(false);
    expect(justified.safeParse({ justification: 'ok' }).success).toBe(false);
    expect(justified.safeParse({ justification: 'Duplicate account confirmed by email.' }).success).toBe(true);
  });
});
