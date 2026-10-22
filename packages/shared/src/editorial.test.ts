import { describe, expect, it } from 'vitest';
import { reviewReportSchema, similaritySchema, similarityWithinThreshold } from './editorial';

describe('similarityWithinThreshold', () => {
  it.each([
    [0, 0, true],
    [18.99, 5, true],
    [19, 1, false],
    [10, 5.01, false],
    [25, 2, false],
  ])('total %d%%, max source %d%% → %s', (total, max, expected) => {
    expect(similarityWithinThreshold(total, max)).toBe(expected);
  });
});

describe('similaritySchema', () => {
  it('rejects a single source larger than the total', () => {
    expect(similaritySchema.safeParse({ total: 4, max_source: 6 }).success).toBe(false);
  });
});

describe('reviewReportSchema', () => {
  const report = {
    originality: 4,
    design_soundness: 3,
    statistics: 3,
    conclusions: 4,
    clarity: 5,
    recommendation: 'minor_revision',
    author_comments: 'The design is sound; please add replication details.',
    conflict_declared: false,
  };

  it('accepts a complete report', () => {
    expect(reviewReportSchema.safeParse(report).success).toBe(true);
  });

  it('rejects a score outside 1–5', () => {
    expect(reviewReportSchema.safeParse({ ...report, clarity: 6 }).success).toBe(false);
  });

  it('requires detail when a conflict is declared', () => {
    expect(reviewReportSchema.safeParse({ ...report, conflict_declared: true }).success).toBe(false);
  });
});
