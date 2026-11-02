import 'server-only';
import { cookies } from 'next/headers';
import { tenantHeaders } from './tenant';
import { redirect } from 'next/navigation';
import type { MeResponse } from '@jbi/shared';
import { webEnv } from './env';

// Server-side fetch to the api, forwarding the visitor's session cookie.
export async function apiGet<T>(path: string): Promise<{ status: number; data: T | null }> {
  const cookieHeader = (await cookies()).toString();
  const res = await fetch(new URL(path, webEnv().API_URL), {
    headers: { ...(await tenantHeaders()), ...(cookieHeader ? { cookie: cookieHeader } : {}) },
    cache: 'no-store',
  });
  const data = res.headers.get('content-type')?.includes('application/json')
    ? ((await res.json()) as T)
    : null;
  return { status: res.status, data: res.ok ? data : null };
}

export async function getMe(): Promise<MeResponse | null> {
  try {
    return (await apiGet<MeResponse>('/auth/me')).data;
  } catch {
    return null;
  }
}

// For pages that need a signed-in user who has cleared MFA if their role
// demands it. Sends them to the right place otherwise.
export async function requireUser(): Promise<MeResponse> {
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.mfa_required && !me.mfa_verified) redirect('/mfa');
  return me;
}

// GET a resource the page cannot render without; maps 401/403/404 to the
// right response instead of an error page.
export async function load<T>(path: string): Promise<T> {
  const { status, data } = await apiGet<T>(path);
  if (status === 401) redirect('/login');
  if (status === 403) redirect('/forbidden');
  if (status === 404 || data === null) {
    const { notFound } = await import('next/navigation');
    notFound();
  }
  return data as T;
}
