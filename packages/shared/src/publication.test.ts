import { describe, expect, it } from 'vitest';
import { articleDoi, articleSlug, noticeDoi } from './publication';

describe('DOIs', () => {
  it('follows 10.PREFIX/agriome.v{volume}i{issue}.{n}', () => {
    expect(articleDoi('10.XXXXX', 1, 2, 3)).toBe('10.XXXXX/agriome.v1i2.3');
  });

  it('derives notice DOIs from the original', () => {
    const original = '10.XXXXX/agriome.v1i2.3';
    expect(noticeDoi(original, 'correction', 1)).toBe('10.XXXXX/agriome.v1i2.3.c1');
    expect(noticeDoi(original, 'correction', 2)).toBe('10.XXXXX/agriome.v1i2.3.c2');
    expect(noticeDoi(original, 'retraction', 1)).toBe('10.XXXXX/agriome.v1i2.3.r');
    expect(noticeDoi(original, 'expression_of_concern', 1)).toBe('10.XXXXX/agriome.v1i2.3.e1');
  });

  it('uses the lower-cased DOI suffix as the public slug', () => {
    expect(articleSlug('10.XXXXX/agriome.v1i2.3.R')).toBe('agriome.v1i2.3.r');
  });
});
