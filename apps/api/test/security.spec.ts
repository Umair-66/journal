import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CSRF_HEADER, SESSION_COOKIE } from '@jbi/shared';
import { RATE_LIMITS } from '../src/common/rate-limit';
import { createTestApp, draftBody, loginAs, PASSWORD, sectionId, type TestApp, uniqueEmail } from './helpers';

// Hardening (DELIVERY_PLAN 5): security headers, CSRF and rate limits. The
// rest of the suite runs with rate limits off; this file turns them on.
process.env.RATE_LIMIT_ENABLED = 'true';

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

describe('security headers (helmet)', () => {
  it('sends nosniff, frame denial, a locked-down CSP and no X-Powered-By', async () => {
    const res = await t.http().get('/health').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    // Exactly this: no page-oriented defaults merged in (Phase 5, H-1).
    expect(res.headers['content-security-policy']).toBe("default-src 'none';frame-ancestors 'none'");
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('CORS', () => {
  it('allows only the web origin, with credentials', async () => {
    const ok = await t.http().options('/auth/login').set('Origin', 'http://localhost:3000').set('Access-Control-Request-Method', 'POST');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const evil = await t.http().options('/auth/login').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'POST');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('CSRF on state-changing routes', () => {
  async function signedIn() {
    const { agent } = await loginAs(t, { roles: ['author'] });
    return agent;
  }

  it('refuses a foreign Origin (403)', async () => {
    const agent = await signedIn();
    const res = await agent.post('/auth/logout').set('Origin', 'https://evil.example').set(CSRF_HEADER, '1').expect(403);
    expect(res.body.code).toBe('csrf');
  });

  // The web app and the api are different sites when hosted apart (Vercel
  // and Render), so cross-site is allowed only with an Origin on the list.
  it('refuses a request the browser marks cross-site unless its Origin is the web app’s (403)', async () => {
    const agent = await signedIn();
    await agent.post('/auth/logout').set('Sec-Fetch-Site', 'cross-site').set(CSRF_HEADER, '1').expect(403);
    await agent.post('/auth/logout').set('Origin', 'https://evil.example').set('Sec-Fetch-Site', 'cross-site').set(CSRF_HEADER, '1').expect(403);
    // And the web app's own origin, cross-site, still needs the CSRF header.
    await agent.post('/auth/logout').set('Origin', 'http://localhost:3000').set('Sec-Fetch-Site', 'cross-site').expect(403);
    await agent.post('/auth/logout').set('Origin', 'http://localhost:3000').set('Sec-Fetch-Site', 'cross-site').set(CSRF_HEADER, '1').expect(204);
  });

  it('refuses a browser request with a session but without the CSRF header (403)', async () => {
    const agent = await signedIn();
    const res = await agent.post('/auth/logout').set('Origin', 'http://localhost:3000').set('Sec-Fetch-Site', 'same-origin').expect(403);
    expect(res.body.message).toBe('Missing CSRF header');
  });

  it('accepts the web app’s own request: same origin, with the header', async () => {
    const agent = await signedIn();
    await agent.post('/auth/logout').set('Origin', 'http://localhost:3000').set('Sec-Fetch-Site', 'same-origin').set(CSRF_HEADER, '1').expect(204);
  });

  it('does not apply to reads, or to non-browser clients without a session', async () => {
    const agent = await signedIn();
    await agent.get('/auth/me').set('Origin', 'https://evil.example').expect(200);
    await t.http().post('/oai').type('form').send({ verb: 'Identify' }).expect(200);
    expect(SESSION_COOKIE).toBe('jbi_session');
  });
});

describe('rate limits', () => {
  // A fresh app per test: the counters are in memory, per instance.
  let r: TestApp;
  beforeEach(async () => {
    r = await createTestApp();
  });
  afterEach(async () => {
    await r.close();
  });

  it(`allows ${RATE_LIMITS.auth.limit} sign-in attempts a minute per address, then answers 429`, async () => {
    const email = uniqueEmail();
    for (let i = 0; i < RATE_LIMITS.auth.limit; i++) {
      await r.http().post('/auth/login').send({ email, password: `${PASSWORD}-wrong` }).expect(401);
    }
    const res = await r.http().post('/auth/login').send({ email, password: PASSWORD }).expect(429);
    expect(res.body.message).toContain('Too many requests');
    expect(res.headers['retry-after-auth']).toBeDefined();
  });

  it('limits password-reset requests the same way', async () => {
    for (let i = 0; i < RATE_LIMITS.auth.limit; i++) {
      await r.http().post('/auth/password-reset/request').send({ email: uniqueEmail() }).expect(202);
    }
    await r.http().post('/auth/password-reset/request').send({ email: uniqueEmail() }).expect(429);
  });

  it(`allows ${RATE_LIMITS.upload.limit} uploads an hour per address, then answers 429`, async () => {
    const { agent } = await loginAs(r, { roles: ['author'] });
    const created = await agent
      .post('/submissions')
      .send(await draftBody(r.db, await sectionId(r.db, 'molecular-biology-genetics'), 'research_article'))
      .expect(201);
    // Without a file the upload is refused (400) — after it has been counted.
    for (let i = 0; i < RATE_LIMITS.upload.limit; i++) {
      await agent.post(`/submissions/${created.body.id}/files`).field('kind', 'title_page').expect(400);
    }
    await agent.post(`/submissions/${created.body.id}/files`).field('kind', 'title_page').expect(429);
  });

  it('does not limit ordinary reads', async () => {
    const { agent } = await loginAs(r, { roles: ['author'] });
    for (let i = 0; i < 30; i++) await agent.get('/auth/me').expect(200);
  });
});
