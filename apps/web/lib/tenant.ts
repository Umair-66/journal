import 'server-only';
import { headers } from 'next/headers';
import { webEnv } from './env';
import { visitorHost, visitorIp } from './visitor';

// Phase 9: the journal a server-rendered page is for, passed on to the api.
// The visitor's host goes as X-Forwarded-Host (enough locally, where the
// api trusts its one proxy hop) and as X-JBI-Host with WEB_PROXY_SECRET
// (in deployment, where Vercel and Caddy stand between); on the platform's
// host the journal the middleware found goes as X-Journal.
export async function tenantHeaders(): Promise<Record<string, string>> {
  let h: Headers;
  try {
    h = await headers();
  } catch {
    return {}; // outside a request (render tests)
  }
  const out: Record<string, string> = {};
  const host = visitorHost(h);
  if (host) {
    out['x-forwarded-host'] = host;
    out['x-jbi-host'] = host;
  }
  const ip = visitorIp(h);
  if (ip) out['x-jbi-client-ip'] = ip;
  const secret = process.env.WEB_PROXY_SECRET;
  if (secret) out['x-jbi-proxy-secret'] = secret;
  const journal = h.get('x-journal');
  if (journal) out['x-journal'] = journal;
  return out;
}

export interface JournalHere {
  slug: string;
  name: string;
  short_code: string;
  status: 'trial' | 'active' | 'suspended' | 'cancelled';
  // The canonical article address, with {slug} to fill in.
  article_url: string;
}

// The journal this request is for: null on the platform's own host with no
// journal named, or on a host the platform does not know.
export async function journalHere(): Promise<JournalHere | null> {
  try {
    const res = await fetch(new URL('/public/journal', webEnv().API_URL), { cache: 'no-store', headers: await tenantHeaders() });
    return res.ok ? ((await res.json()) as JournalHere) : null;
  } catch {
    return null;
  }
}

// The canonical address of an article page, as the publish gate checks it.
export async function articleUrl(slug: string): Promise<string> {
  const journal = await journalHere();
  return (journal?.article_url ?? `${webEnv().NEXT_PUBLIC_SITE_URL}/articles/{slug}`).replace('{slug}', encodeURIComponent(slug));
}

export async function currentPath(): Promise<string> {
  try {
    return (await headers()).get('x-path') ?? '/';
  } catch {
    return '/';
  }
}
