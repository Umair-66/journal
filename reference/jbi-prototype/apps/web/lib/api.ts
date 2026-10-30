import { cookies } from 'next/headers';

const API = process.env.API_INTERNAL_URL || 'http://localhost:4000';

/** Server-side fetch to the API, forwarding the visitor's session cookie. Returns null on 404. */
export async function serverApi<T = any>(path: string): Promise<T | null> {
  const c = cookies().get('jbi_session');
  const r = await fetch(API + path, { cache: 'no-store', headers: c ? { cookie: `jbi_session=${c.value}` } : {} });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`API ${path} failed with ${r.status}`);
  return r.json();
}

export type Me = { id: string; email: string; first_name: string; last_name: string; roles: string[]; email_verified: boolean } | null;
export async function getMe(): Promise<Me> {
  try { return (await serverApi<{ user: Me }>('/auth/me'))?.user ?? null; } catch { return null; }
}
export async function getSettings() {
  try { return (await serverApi('/public/settings')) || {}; } catch { return {}; }
}
