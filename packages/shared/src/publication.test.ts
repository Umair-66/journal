import { describe, expect, it } from 'vitest';
import {
  articleDoi,
  issueDoi,
  articleSlug,
  FEES_STATUS_LABELS,
  FEES_STATUSES,
  feesStatus,
  noticeDoi,
  PUBLISHING_MODEL_LABELS,
  PUBLISHING_MODELS,
  publishingModel,
} from './publication';

describe('DOIs', () => {
  it('follows 10.PREFIX/{journal}.v{volume}i{issue}.{n}', () => {
    expect(articleDoi('10.XXXXX', 'jbi', 1, 2, 3)).toBe('10.XXXXX/jbi.v1i2.3');
    expect(articleDoi('10.XXXXX', 'plant-path', 4, 1, 2)).toBe('10.XXXXX/plant-path.v4i1.2');
    expect(issueDoi('10.XXXXX', 'jbi', 1, 2)).toBe('10.XXXXX/jbi.v1i2');
  });

  it('derives notice DOIs from the original', () => {
    const original = '10.XXXXX/jbi.v1i2.3';
    expect(noticeDoi(original, 'correction', 1)).toBe('10.XXXXX/jbi.v1i2.3.c1');
    expect(noticeDoi(original, 'correction', 2)).toBe('10.XXXXX/jbi.v1i2.3.c2');
    expect(noticeDoi(original, 'retraction', 1)).toBe('10.XXXXX/jbi.v1i2.3.r');
    expect(noticeDoi(original, 'expression_of_concern', 1)).toBe('10.XXXXX/jbi.v1i2.3.e1');
  });

  it('uses the lower-cased DOI suffix as the public slug', () => {
    expect(articleSlug('10.XXXXX/jbi.v1i2.3.R')).toBe('jbi.v1i2.3.r');
  });
});

describe('publishing model and fees status (R4, R6)', () => {
  it('reads a known value and treats anything else as to be confirmed', () => {
    expect(publishingModel('open_access')).toBe('open_access');
    expect(publishingModel('hybrid')).toBe('hybrid');
    expect(publishingModel('Open access')).toBe('tbc');
    expect(publishingModel(undefined)).toBe('tbc');
    expect(feesStatus('none')).toBe('none');
    expect(feesStatus('apc')).toBe('apc');
    expect(feesStatus('free')).toBe('tbc');
  });

  it('labels every value', () => {
    for (const m of PUBLISHING_MODELS) expect(PUBLISHING_MODEL_LABELS[m]).toBeTruthy();
    for (const f of FEES_STATUSES) expect(FEES_STATUS_LABELS[f]).toBeTruthy();
    expect(PUBLISHING_MODEL_LABELS.tbc).toBe('To be confirmed');
  });
});
