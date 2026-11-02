'use client';

import { CSRF_HEADER } from '@jbi/shared';

// ?next=, for after signing in: a path on this site only.
export function nextPath(fallback = '/'): string {
  if (typeof window === 'undefined') return fallback;
  const next = new URLSearchParams(window.location.search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') ? next : fallback;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly issues: { path: string; message: string }[] = [],
    readonly code?: string,
  ) {
    super(message);
  }
}

// Browser-side call to the api through the /api rewrite (same origin, so the
// httpOnly session cookie travels automatically).
export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown; form?: FormData } = {},
): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (init.body !== undefined || init.form ? 'POST' : 'GET'),
    // The CSRF header goes on every call; the api requires it on writes.
    headers: { [CSRF_HEADER]: '1', ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    credentials: 'same-origin',
  });
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data: unknown = isJson ? await res.json() : null;
  if (!res.ok) {
    const body = (data ?? {}) as { message?: unknown; issues?: { path: string; message: string }[]; code?: string };
    const message =
      typeof body.message === 'string'
        ? body.message
        : Array.isArray(body.message)
          ? body.message.join('; ')
          : `Request failed (${res.status})`;
    throw new ApiError(res.status, message, body.issues ?? [], body.code);
  }
  return data as T;
}
