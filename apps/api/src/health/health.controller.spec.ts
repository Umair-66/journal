import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { healthResponseSchema } from '@jbi/shared';
import { createTestApp, type TestApp } from '../../test/helpers';

describe('GET /health', () => {
  let t: TestApp;
  const saved = { ...process.env };

  beforeAll(async () => {
    // As in production: the api's own host is a platform host and names no
    // journal (DEFAULT_JOURNAL empty), which is where deploy.sh asks.
    process.env.DEFAULT_JOURNAL = '';
    process.env.PLATFORM_HOSTS = 'localhost,127.0.0.1,api.platform.test';
    t = await createTestApp();
  });

  afterAll(async () => {
    process.env = { ...saved };
    await t.close();
  });

  it('returns 200 without a session, with a body matching the shared schema', async () => {
    const response = await request(t.app.getHttpServer()).get('/health').expect(200);
    expect(healthResponseSchema.safeParse(response.body).success).toBe(true);
  });

  it('answers on the api’s own host, which names no journal', async () => {
    await request(t.app.getHttpServer()).get('/health').set('Host', 'api.platform.test').expect(200);
  });

  // Render asks its health check on the service's onrender.com name (or
  // localhost:<PORT>), which is no journal's and need not be a platform host.
  it('answers on any host, while every other route there is 404', async () => {
    for (const host of ['jbi-api.onrender.com', 'localhost:10000']) {
      await request(t.app.getHttpServer()).get('/health').set('Host', host).expect(200);
      await request(t.app.getHttpServer()).get('/health/ready').set('Host', host).expect(200);
    }
    const other = await request(t.app.getHttpServer()).get('/public/journal').set('Host', 'jbi-api.onrender.com').expect(404);
    expect(other.body.code).toBe('unknown_journal');
  });

  it('is ready once the database answers with every migration this build has applied', async () => {
    const res = await request(t.app.getHttpServer()).get('/health/ready').set('Host', 'api.platform.test').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.migration).toBeGreaterThanOrEqual(19);
  });
});
