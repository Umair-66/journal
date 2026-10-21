import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from './health';

describe('healthResponseSchema', () => {
  it('accepts a well-formed response', () => {
    const result = healthResponseSchema.safeParse({
      status: 'ok',
      service: 'api',
      time: new Date().toISOString(),
    });
    expect(result.success).toBe(true);
  });

  it('rejects any other status', () => {
    const result = healthResponseSchema.safeParse({
      status: 'degraded',
      service: 'api',
      time: new Date().toISOString(),
    });
    expect(result.success).toBe(false);
  });
});
