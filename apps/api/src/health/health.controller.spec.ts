import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { healthResponseSchema } from '@agriome/shared';
import { createTestApp, type TestApp } from '../../test/helpers';

describe('GET /health', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it('returns 200 without a session, with a body matching the shared schema', async () => {
    const response = await request(t.app.getHttpServer()).get('/health').expect(200);
    expect(healthResponseSchema.safeParse(response.body).success).toBe(true);
  });
});
