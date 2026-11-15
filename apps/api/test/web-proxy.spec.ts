import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers';

// Deployment: Vercel → Caddy → api. Caddy names the api's own host and
// Vercel's address; the web app names the journal's host and the visitor's
// address in X-JBI-Host / X-JBI-Client-IP, trusted only with the shared
// WEB_PROXY_SECRET (common/web-proxy.ts).

const SECRET = 'w'.repeat(48);
const OLD = 'o'.repeat(48);
let t: TestApp;
const saved = { ...process.env };

beforeAll(async () => {
  // Mid-rotation: the new secret and the old one are both accepted.
  process.env.WEB_PROXY_SECRET = `${SECRET},${OLD}`;
  // As in deployment: Caddy's host for the api is a platform host.
  process.env.PLATFORM_HOSTS = 'localhost,127.0.0.1,api.platform.test';
  t = await createTestApp();
  await t.db.query(`UPDATE journals SET extra_domains = array_append(extra_domains, 'proxy-test.example.org') WHERE slug = 'jbi' AND NOT 'proxy-test.example.org' = ANY (extra_domains)`);
});
afterAll(async () => {
  await t.db.query(`UPDATE journals SET extra_domains = array_remove(extra_domains, 'proxy-test.example.org') WHERE slug = 'jbi'`);
  process.env = { ...saved };
  await t.close();
});

// What Caddy sends on for every request: its own host and Vercel's address.
const viaCaddy = (req: ReturnType<ReturnType<TestApp['http']>['get']>) =>
  req.set('Host', 'api.platform.test').set('X-Forwarded-Host', 'api.platform.test').set('X-Forwarded-For', '76.76.21.9');

describe('the web app’s proxy headers', () => {
  it('with the secret, resolve the journal from the host the web app names', async () => {
    const res = await viaCaddy(t.http().get('/public/journal'))
      .set('x-jbi-proxy-secret', SECRET)
      .set('x-jbi-host', 'proxy-test.example.org')
      .expect(200);
    expect(res.body.slug).toBe('jbi');
  });

  it('accepts the old secret too while it is being rotated out', async () => {
    const res = await viaCaddy(t.http().get('/public/journal')).set('x-jbi-proxy-secret', OLD).set('x-jbi-host', 'proxy-test.example.org').expect(200);
    expect(res.body.slug).toBe('jbi');
    await viaCaddy(t.http().get('/public/journal')).set('x-jbi-proxy-secret', OLD).set('x-jbi-host', 'nobody.example').expect(404);
  });

  it('with a wrong secret, or none, are ignored: the request is the api host’s', async () => {
    // api.platform.test is a platform host naming no journal → DEFAULT_JOURNAL (jbi in tests),
    // so name an unknown host to see the difference.
    await viaCaddy(t.http().get('/public/journal')).set('x-jbi-proxy-secret', SECRET).set('x-jbi-host', 'nobody.example').expect(404);
    const wrong = await viaCaddy(t.http().get('/public/journal')).set('x-jbi-proxy-secret', 'guess').set('x-jbi-host', 'nobody.example');
    expect(wrong.status).toBe(200); // ignored: resolved as the api's own (platform) host
    const none = await viaCaddy(t.http().get('/public/journal')).set('x-jbi-host', 'nobody.example');
    expect(none.status).toBe(200);
  });

  it('with the secret, give the rate limits and the audit trail the visitor’s address, not Vercel’s', async () => {
    const email = `nobody-${Date.now()}@example.org`;
    await t
      .http()
      .post('/auth/login')
      .set('Host', 'api.platform.test')
      .set('X-Forwarded-For', '76.76.21.9')
      .set('x-jbi-proxy-secret', SECRET)
      .set('x-jbi-host', 'proxy-test.example.org')
      .set('x-jbi-client-ip', '198.51.100.23')
      .send({ email, password: 'wrong-password-123' })
      .expect(401);
    const row = await t.db.one<{ ip: string }>(
      `SELECT host(ip_address) AS ip FROM audit_events WHERE action = 'auth.login_failed' AND subject_id = $1 ORDER BY occurred_at DESC LIMIT 1`,
      [email],
    );
    expect(row?.ip).toBe('198.51.100.23');
  });

  it('drops a malformed host or address even with the secret', async () => {
    const res = await viaCaddy(t.http().get('/public/journal'))
      .set('x-jbi-proxy-secret', SECRET)
      .set('x-jbi-host', 'evil.example/../x')
      .set('x-jbi-client-ip', 'not-an-ip');
    expect(res.status).toBe(200); // fell back to the api's own host
  });
});
