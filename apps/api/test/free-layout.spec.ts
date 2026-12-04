import { authenticator } from 'otplib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CSRF_HEADER, SESSION_COOKIE } from '@jbi/shared';
import { draft } from './fixtures';
import { createTestApp, createUser, login, PASSWORD, type TestApp, type TestUser } from './helpers';

// The free deployment (deploy/DEPLOY_FREE.md): the web app on Vercel at
// journal-three-khaki.vercel.app, the api on Render at jbi-api.onrender.com,
// no domain of their own yet. Both names are platform hosts; JBI is
// DEFAULT_JOURNAL; the session cookie is SameSite=None; Secure.
//
//   proxied  the browser calls /api/* on the vercel.app name and Vercel
//            forwards it (X-JBI-Host + WEB_PROXY_SECRET): how the web app works
//   direct   the vercel.app page calls the onrender.com api itself:
//            cross-site (two different sites), CORS with credentials

const SECRET = 'r'.repeat(48);
const API = 'jbi-api.onrender.com';
const WEB = 'journal-three-khaki.vercel.app';
const ORIGIN = `https://${WEB}`;

let t: TestApp;
let editor: TestUser;
let author: TestUser;
let submissionId: string;
let fileId: string;
const saved = { ...process.env };

beforeAll(async () => {
  // The author's draft, made by an app on the default cookie, which the
  // test client's jar can hold over plain http.
  t = await createTestApp();
  author = await createUser(t.db, { roles: ['author'] });
  submissionId = await draft(t, await login(t, author), author);
  const sub = await (await login(t, author)).get(`/submissions/${submissionId}`).expect(200);
  fileId = (sub.body.files as { id: string; kind: string }[]).find((f) => f.kind === 'manuscript_anonymised')!.id;
  await t.close();

  Object.assign(process.env, {
    WEB_PROXY_SECRET: SECRET,
    PLATFORM_DOMAIN: WEB,
    PLATFORM_HOSTS: `${API},${WEB},127.0.0.1,localhost`,
    DEFAULT_JOURNAL: 'jbi',
    WEB_URL: ORIGIN,
    API_CORS_ORIGIN: ORIGIN,
    COOKIE_SAMESITE: 'none',
  });
  delete process.env.COOKIE_DOMAIN;
  t = await createTestApp();
  editor = await createUser(t.db, { roles: ['editor_in_chief'], mfa: true });
});
afterAll(async () => {
  process.env = { ...saved };
  await t.close();
});

type Mode = 'proxied' | 'direct';

// A browser's requests, its cookie held by hand (the test client's jar will
// not send a Secure cookie over plain http).
function browser(mode: Mode) {
  let cookie = '';
  const setCookies: string[] = [];
  const req = (method: 'get' | 'post', path: string) => {
    let r = t.http()[method](path).set('Host', API).set('Origin', ORIGIN);
    r =
      mode === 'proxied'
        ? r.set('x-jbi-proxy-secret', SECRET).set('x-jbi-host', WEB).set('x-jbi-client-ip', '198.51.100.7').set('Sec-Fetch-Site', 'same-origin')
        : r.set('Sec-Fetch-Site', 'cross-site');
    if (cookie) r = r.set('Cookie', cookie);
    return r;
  };
  const keep = (res: { headers: Record<string, unknown> }) => {
    const session = ((res.headers['set-cookie'] as string[] | undefined) ?? []).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    if (session) {
      setCookies.push(session);
      cookie = session.split(';')[0]!;
    }
    return res;
  };
  return { req, keep, setCookies };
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

describe.each<Mode>(['proxied', 'direct'])('the free layout, %s: sign-in, two-factor sign-in, a file download', (mode) => {
  it('signs in to JBI with a SameSite=None; Secure; HttpOnly cookie', async () => {
    const b = await signIn(mode, author);
    const set = b.setCookies.at(-1)!;
    expect(set).toMatch(/SameSite=None/i);
    expect(set).toMatch(/; Secure/i);
    expect(set).toMatch(/HttpOnly/i);
    expect(set).not.toMatch(/Domain=/i); // host-only: no COOKIE_DOMAIN on the free path
    const me = await b.req('get', '/auth/me').expect(200);
    expect(me.body.email).toBe(author.email);
  });

  it('completes two-factor sign-in; the session then carries JBI’s roles', async () => {
    const b = await signIn(mode, editor);
    expect((await b.req('get', '/auth/me').expect(200)).body).toMatchObject({ mfa_required: true, mfa_verified: false });
    await b.req('post', '/auth/mfa/verify').send({ code: authenticator.generate(editor.mfaSecret!) }).expect(403); // no CSRF header
    b.keep(await b.req('post', '/auth/mfa/verify').set(CSRF_HEADER, '1').send({ code: authenticator.generate(editor.mfaSecret!) }).expect(204));
    const me = (await b.req('get', '/auth/me').expect(200)).body;
    expect(me.mfa_verified).toBe(true);
    expect(me.roles.map((r: { role: string }) => r.role)).toContain('editor_in_chief');
  });

  it('gets a signed download link for the author’s own file', async () => {
    const b = await signIn(mode, author);
    const res = await b.req('get', `/submissions/${submissionId}/files/${fileId}/url`).expect(200);
    expect(res.body.url).toEqual(expect.any(String));
    if (mode === 'direct') expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
  });
});

describe('the free layout: CORS and CSRF', () => {
  it('answers the Vercel origin’s preflight with credentials; refuses other sites', async () => {
    const preflight = (origin: string) =>
      t
        .http()
        .options('/auth/login')
        .set('Host', API)
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', `content-type,${CSRF_HEADER}`);
    const ok = await preflight(ORIGIN).expect(204);
    expect(ok.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    for (const origin of ['https://evil.example', 'https://journal-three-khaki.vercel.app.evil.example']) {
      expect((await preflight(origin)).headers['access-control-allow-origin']).toBeUndefined();
    }
  });

  it('refuses a signed-in write from another site, with or without the CSRF header', async () => {
    const b = await signIn('direct', author);
    const cookie = b.setCookies.at(-1)!.split(';')[0]!;
    for (const csrf of [true, false]) {
      let r = t.http().post('/auth/logout').set('Host', API).set('Origin', 'https://evil.example').set('Sec-Fetch-Site', 'cross-site').set('Cookie', cookie);
      if (csrf) r = r.set(CSRF_HEADER, '1');
      await r.expect(403);
    }
  });
});
