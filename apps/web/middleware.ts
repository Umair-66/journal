import { NextResponse, type NextRequest } from 'next/server';

// Phase 9: which journal a request is for. On a journal's own domain the api
// decides from the Host. On the platform's host (localhost in development)
// the journal is named by ?journal=<slug>, remembered in a cookie so the
// rest of the visit stays on it, and passed to the api as X-Journal — on
// the /api rewrite and on every server-side fetch (lib/server-api.ts).
// The path goes along as X-Path so the root layout can tell which pages a
// suspended journal still shows (sign-in, the owner's billing page).

export const JOURNAL_COOKIE = 'jbi_journal';
const SLUG = /^[a-z][a-z0-9-]{1,40}$/;

function platformHosts(): Set<string> {
  return new Set(
    [process.env.PLATFORM_DOMAIN ?? 'localhost', ...(process.env.PLATFORM_HOSTS ?? 'localhost,127.0.0.1').split(',')]
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.delete('x-journal');
  headers.set('x-path', req.nextUrl.pathname);
  const host = (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '').split(':')[0]!.toLowerCase();
  let remember: string | null | undefined;
  if (platformHosts().has(host)) {
    const asked = req.nextUrl.searchParams.get('journal');
    if (asked !== null) remember = SLUG.test(asked) ? asked : null;
    const slug = asked !== null ? remember : req.cookies.get(JOURNAL_COOKIE)?.value;
    if (slug && SLUG.test(slug)) headers.set('x-journal', slug);
  }
  const res = NextResponse.next({ request: { headers } });
  if (remember) res.cookies.set(JOURNAL_COOKIE, remember, { path: '/', sameSite: 'lax', httpOnly: true });
  else if (remember === null) res.cookies.delete(JOURNAL_COOKIE);
  return res;
}

export const config = {
  // Everything but Next's own assets and the static brand files.
  matcher: ['/((?!_next/static|_next/image|brand/|favicon|icon.svg).*)'],
};
