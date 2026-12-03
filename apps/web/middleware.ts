import { NextResponse, type NextRequest } from 'next/server';
import { visitorHost, visitorIp } from './lib/visitor';

// Phase 9: which journal a request is for. On a journal's own domain (or
// its <slug>.<PLATFORM_DOMAIN> subdomain) the api decides from the host. On
// the platform's host (localhost in development) the journal is named by
// ?journal=<slug>, remembered in a cookie so the rest of the visit stays on
// it, and passed to the api as X-Journal — on the /api proxy and on every
// server-side fetch (lib/server-api.ts).
// The path goes along as X-Path so the root layout can tell which pages a
// suspended journal still shows (sign-in, the owner's billing page).
//
// Deployment: on Vercel the host is the one the visitor asked for
// (X-Forwarded-Host, as Vercel passes it). The browser's /api/* and /oai
// are proxied from here to API_URL, so the browser only ever talks to the
// journal's own domain and the session cookie stays first-party there,
// where server-side rendering reads it. Between Vercel and the api sit
// Caddy and the internet, so the host and the visitor's address travel in
// X-JBI-Host and X-JBI-Client-IP, vouched for by WEB_PROXY_SECRET.

export const JOURNAL_COOKIE = 'jbi_journal';
const SLUG = /^[a-z][a-z0-9-]{1,40}$/;
// Headers only this middleware may set; whatever the browser sent is dropped.
const PROXY_HEADERS = ['x-jbi-host', 'x-jbi-client-ip', 'x-jbi-proxy-secret'];

// The hosts that are the platform rather than one journal: PLATFORM_DOMAIN,
// PLATFORM_HOSTS (comma-separated), and on Vercel the project's own
// addresses even when PLATFORM_HOSTS leaves them out: its production
// *.vercel.app name (VERCEL_PROJECT_PRODUCTION_URL) and this deployment's
// (VERCEL_URL). Vercel sets both itself.
export function platformHosts(env: Record<string, string | undefined> = process.env): Set<string> {
  return new Set(
    [
      env.PLATFORM_DOMAIN ?? 'localhost',
      ...(env.PLATFORM_HOSTS ?? 'localhost,127.0.0.1').split(','),
      env.VERCEL_PROJECT_PRODUCTION_URL ?? '',
      env.VERCEL_URL ?? '',
    ]
      .map((h) => h.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, ''))
      .filter(Boolean),
  );
}

// Where /api/<path> and /oai go on the api.
function apiTarget(req: NextRequest): URL | null {
  const path = req.nextUrl.pathname;
  const api = process.env.API_URL;
  if (!api) return null;
  let rest: string;
  if (path.startsWith('/api/')) rest = path.slice('/api'.length);
  else if (path === '/oai') rest = '/oai';
  else return null;
  const target = new URL(api.replace(/\/+$/, '') + rest);
  target.search = req.nextUrl.search;
  return target;
}

export function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.delete('x-journal');
  for (const h of PROXY_HEADERS) headers.delete(h);
  headers.set('x-path', req.nextUrl.pathname);
  const host = visitorHost(req.headers);
  let remember: string | null | undefined;
  if (platformHosts().has(host)) {
    const asked = req.nextUrl.searchParams.get('journal');
    if (asked !== null) remember = SLUG.test(asked) ? asked : null;
    const slug = asked !== null ? remember : req.cookies.get(JOURNAL_COOKIE)?.value;
    if (slug && SLUG.test(slug)) headers.set('x-journal', slug);
  }

  const target = apiTarget(req);
  let res: NextResponse;
  if (target) {
    headers.set('x-forwarded-host', host);
    headers.set('x-jbi-host', host);
    const ip = visitorIp(req.headers);
    if (ip) headers.set('x-jbi-client-ip', ip);
    const secret = process.env.WEB_PROXY_SECRET;
    if (secret) headers.set('x-jbi-proxy-secret', secret);
    res = NextResponse.rewrite(target, { request: { headers } });
  } else {
    res = NextResponse.next({ request: { headers } });
  }
  if (remember) res.cookies.set(JOURNAL_COOKIE, remember, { path: '/', sameSite: 'lax', httpOnly: true, secure: process.env.NODE_ENV === 'production' });
  else if (remember === null) res.cookies.delete(JOURNAL_COOKIE);
  return res;
}

export const config = {
  // Everything but Next's own assets and the static brand files.
  matcher: ['/((?!_next/static|_next/image|brand/|favicon|icon.svg).*)'],
};
