import { notFound } from 'next/navigation';
import type { SiteInfo } from '@agriome/shared';
import { webEnv } from './env';

// Server-side fetch of public data. No cookies: public pages render the same
// for everyone, and are server-rendered on every request (Scholar and DOAJ
// crawl HTML, not JavaScript).
export async function publicGet<T>(path: string): Promise<T> {
  const res = await fetch(new URL(`/public${path}`, webEnv().API_URL), { cache: 'no-store' });
  if (res.status === 404) notFound();
  if (!res.ok) throw new Error(`api ${path} answered ${res.status}`);
  return (await res.json()) as T;
}

export async function siteInfo(): Promise<SiteInfo | null> {
  try {
    return await publicGet<SiteInfo>('/site');
  } catch {
    return null;
  }
}
