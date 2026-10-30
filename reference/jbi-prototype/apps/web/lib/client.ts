'use client';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Browser fetch to the API through the same-origin /api proxy. */
export async function api<T = any>(method: string, path: string, body?: any): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const r = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: { 'x-jbi': '1', ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const text = await r.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) {
    const msg = Array.isArray(data?.message) ? data.message.join(', ') : data?.message || `Request failed (${r.status})`;
    throw new ApiError(r.status, msg);
  }
  return data as T;
}

export const fmtSize = (n: number) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
