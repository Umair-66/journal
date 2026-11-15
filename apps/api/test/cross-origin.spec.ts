import { authenticator } from 'otplib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF_HEADER, SESSION_COOKIE } from '@jbi/shared';
import { draft } from './fixtures';
import { createTestApp, createUser, login, PASSWORD, type TestApp, type TestUser } from './helpers';

// Deployment: the web app on Vercel (each journal's own domain), the api on
// the VPS at api.<platform domain>. Two ways a browser reaches the api, both
// covered for sign-in, two-factor sign-in and a file download:
//
//   proxied  through the journal's own domain (the web app's /api proxy):
//            the api sees the journal's host via X-JBI-Host + the secret,
//            and the cookie is the journal domain's own (host-only);
//   direct   from a journal's page to api.<platform domain>, cross-origin:
//            CORS with credentials, the journal from the Origin, and a
//            SameSite=None; Secure cookie, Domain=<COOKIE_DOMAIN> on the api.

const SECRET = 'p'.repeat(48);
const API_HOST = 'api.platform.test';
const JOURNAL = 'xo-journal.example.org';
const ORIGIN = `https://${JOURNAL}`;

let t: TestApp;
let editor: TestUser;
let author: TestUser;
let submissionId: string;
let fileId: string;
const saved = { ...process.env };

beforeAll(async () => {
  // A draft with files, made the ordinary way by an app on the default
  // (Lax, not Secure) cookie, which the test client's jar can hold.
  author = await createUser((await createTestApp().then((plain) => (t = plain))).db, { roles: ['author'] });
  submissionId = await draft(t, await login(t, author), author);
  const sub = await (await login(t, author)).get(`/submissions/${submissionId}`).expect(200);
  fileId = (sub.body.files as { id: string; kind: string }[]).find((f) => f.kind === 'manuscript_anonymised')!.id;
  await t.close();

  Object.assign(process.env, {
    WEB_PROXY_SECRET: SECRET,
    PLATFORM_HOSTS: `localhost,127.0.0.1,${API_HOST}`,
    API_CORS_ORIGIN: 'http://localhost:3000,https://jbi-web.vercel.app',
    COOKIE_SAMESITE: 'none',
    COOKIE_DOMAIN: '.platform.test',
  });
  t = await createTestApp();
  await t.db.query(`UPDATE journals SET extra_domains = array_append(extra_domains, $1) WHERE slug = 'jbi' AND NOT $1 = ANY (extra_domains)`, [JOURNAL]);
  editor = await createUser(t.db, { roles: ['editor_in_chief'], mfa: true });
});
afterAll(async () => {
  await t.db.query(`UPDATE journals SET extra_domains = array_remove(extra_domains, $1) WHERE slug = 'jbi'`, [JOURNAL]);
  process.env = { ...saved };
  await t.close();
});

type Mode = 'proxied' | 'direct';

// A browser's request in either mode, with its cookie held by hand (the
// test client's jar would not send a Secure cookie over plain http).
function browser(mode: Mode) {
  let cookie = '';
  const setCookies: string[] = [];
  const req = (method: 'get' | 'post', path: string) => {
    let r = t.http()[method](path).set('Host', API_HOST).set('Origin', ORIGIN).set('X-Forwarded-For', '76.76.21.9');
    r = mode === 'proxied'
      ? r.set('x-jbi-proxy-secret', SECRET).set('x-jbi-host', JOURNAL).set('x-jbi-client-ip', '198.51.100.40').set('Sec-Fetch-Site', 'same-origin')
      : r.set('Sec-Fetch-Site', 'cross-site');
    if (cookie) r = r.set('Cookie', cookie);
    return r;
  };
  const keep = (res: { headers: Record<string, unknown> }) => {
    const all = (res.headers['set-cookie'] as string[] | undefined) ?? [];
    const session = all.find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    if (session) {
      setCookies.push(session);
      cookie = session.split(';')[0]!;
    }
    return res;
  };
  return { req, keep, setCookies, cookie: () => cookie };
}

async function signIn(mode: Mode, user: TestUser) {
  const b = browser(mode);
  const res = b.keep(await b.req('post', '/auth/login').send({ email: user.email, password: PASSWORD }).expect(200));
  if (mode === 'direct') {
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  }
  return b;
}

describe.each<Mode>(['proxied', 'direct'])('%s: sign-in, two-factor sign-in and a file download', (mode) => {
  it('signs in with a cookie fit for the mode', async () => {
    const b = await signIn(mode, author);
    const set = b.setCookies.at(-1)!;
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=None/i);
    expect(set).toMatch(/Secure/i);
    // The journal's own domain is not under COOKIE_DOMAIN: host-only there.
    // The api's host is: the cookie covers the platform's subdomains.
    if (mode === 'proxied') expect(set).not.toMatch(/Domain=/i);
    else expect(set).toMatch(/Domain=platform\.test/i);
    const me = await b.req('get', '/auth/me').expect(200);
    expect(me.body.email).toBe(author.email);
  });

  it('completes two-factor sign-in, and the session then carries the journal’s roles', async () => {
    const b = await signIn(mode, editor);
    const before = await b.req('get', '/auth/me').expect(200);
    expect(before.body).toMatchObject({ mfa_required: true, mfa_verified: false });
    // Without the CSRF header the write is refused, cross-origin or not.
    await b.req('post', '/auth/mfa/verify').send({ code: authenticator.generate(editor.mfaSecret!) }).expect(403);
    b.keep(await b.req('post', '/auth/mfa/verify').set(CSRF_HEADER, '1').send({ code: authenticator.generate(editor.mfaSecret!) }).expect(204));
    const after = await b.req('get', '/auth/me').expect(200);
    expect(after.body.mfa_verified).toBe(true);
    expect(after.body.roles.map((r: { role: string }) => r.role)).toContain('editor_in_chief');
  });

  it('gets a signed download link for the author’s own file', async () => {
    const b = await signIn(mode, author);
    const res = await b.req('get', `/submissions/${submissionId}/files/${fileId}/url`).expect(200);
    expect(res.body.url).toEqual(expect.any(String));
    if (mode === 'direct') expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
  });
});

describe('CORS', () => {
  const preflight = (origin: string) =>
    t
      .http()
      .options('/auth/login')
      .set('Host', API_HOST)
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', `content-type,${CSRF_HEADER}`);

  it('allows the web app’s origins, the platform’s subdomains and journals’ own domains, with credentials', async () => {
    for (const origin of [ORIGIN, 'https://jbi-web.vercel.app', 'https://soil.platform.test']) {
      const res = await preflight(origin).expect(204);
      expect(res.headers['access-control-allow-origin']).toBe(origin);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
      expect(res.headers['access-control-allow-headers']).toContain(CSRF_HEADER);
    }
  });

  it('allows nobody else', async () => {
    for (const origin of ['https://evil.example', 'https://platform.test.evil.example', 'null']) {
      const res = await preflight(origin);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    }
  });

  it('refuses a signed-in write from another site, even with the CSRF header', async () => {
    const b = await signIn('direct', author);
    await t
      .http()
      .post('/auth/logout')
      .set('Host', API_HOST)
      .set('Origin', 'https://evil.example')
      .set('Sec-Fetch-Site', 'cross-site')
      .set('Cookie', b.cookie())
      .set(CSRF_HEADER, '1')
      .expect(403);
  });
});
