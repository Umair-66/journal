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
//
// A form with a file goes straight to object storage when the api offers
// it (UPLOADS_DIRECT: serverless hosts cap request bodies at a few MB): a
// presigned PUT from POST /uploads, then the same endpoint with JSON naming
// the uploaded object. Where the api answers 404 (direct uploads off) the
// form is posted as multipart, as it always was.
export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown; form?: FormData } = {},
): Promise<T> {
  if (init.form) {
    const direct = await directUpload(init.form);
    if (direct) return api<T>(path, { method: init.method ?? 'POST', body: direct });
  }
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

// Puts the form's file in storage directly and returns the JSON body that
// names it (the form's other fields, upload_key, filename), or null when
// there is no file or the api takes uploads as multipart.
export async function directUpload(form: FormData): Promise<Record<string, string> | null> {
  const file = form.get('file');
  if (!(file instanceof Blob) || file.size === 0) return null;
  const filename = file instanceof File ? file.name : 'upload';
  const contentType = file.type || 'application/octet-stream';
  const presign = await fetch('/api/uploads', {
    method: 'POST',
    headers: { [CSRF_HEADER]: '1', 'content-type': 'application/json' },
    body: JSON.stringify({ filename, content_type: contentType, size: file.size }),
    credentials: 'same-origin',
  });
  if (presign.status === 404) return null; // direct uploads off: multipart
  const grant = (await presign.json().catch(() => ({}))) as {
    upload_key?: string;
    url?: string;
    headers?: Record<string, string>;
    message?: unknown;
    code?: string;
  };
  if (!presign.ok || !grant.url || !grant.upload_key) {
    const message = typeof grant.message === 'string' ? grant.message : Array.isArray(grant.message) ? grant.message.join('; ') : `Upload refused (${presign.status})`;
    throw new ApiError(presign.status, message, [], grant.code);
  }
  const put = await fetch(grant.url, { method: 'PUT', headers: grant.headers ?? { 'content-type': contentType }, body: file });
  if (!put.ok) throw new ApiError(put.status, `The file could not be uploaded (storage answered ${put.status}). Try again.`);
  const fields: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (key !== 'file' && typeof value === 'string') fields[key] = value;
  return { ...fields, upload_key: grant.upload_key, filename };
}
