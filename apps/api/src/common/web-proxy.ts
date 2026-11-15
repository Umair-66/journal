import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';

// Deployment: browser → Vercel (the web app, on the journal's domain) →
// Caddy (api.<domain>) → here. Caddy sets X-Forwarded-Host to the api's own
// name and X-Forwarded-For to Vercel's address, so neither says which
// journal or which visitor. The web app says both, in X-JBI-Host and
// X-JBI-Client-IP, and proves it is the web app with WEB_PROXY_SECRET.
//
// Presented and correct: those values replace X-Forwarded-Host and
// X-Forwarded-For, which Express (trust proxy: one hop) then reads as
// req.hostname and req.ip — the tenant, the rate limits, the audit trail.
// Otherwise they are dropped and the request is what Caddy says it is.
// Without a secret configured (local development) nothing changes.
// Several secrets, comma-separated, are all accepted: rotate by giving the
// api "new,old", then the web app "new", then the api "new".

export const PROXY_SECRET_HEADER = 'x-jbi-proxy-secret';
export const PROXY_HOST_HEADER = 'x-jbi-host';
export const PROXY_IP_HEADER = 'x-jbi-client-ip';

const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const digest = (value: string) => createHash('sha256').update(value).digest();

export function webProxyHeaders(secret: string | undefined) {
  const expected = (secret ?? '').split(',').map((s) => s.trim()).filter(Boolean).map(digest);
  return (req: Request, _res: Response, next: NextFunction) => {
    const presented = req.headers[PROXY_SECRET_HEADER];
    const host = req.headers[PROXY_HOST_HEADER];
    const ip = req.headers[PROXY_IP_HEADER];
    delete req.headers[PROXY_SECRET_HEADER];
    delete req.headers[PROXY_HOST_HEADER];
    delete req.headers[PROXY_IP_HEADER];
    const given = typeof presented === 'string' ? digest(presented) : null;
    // Every candidate is compared, so the time taken says nothing about which matched.
    const match = given !== null && expected.map((e) => timingSafeEqual(given, e)).includes(true);
    if (match) {
      const h = typeof host === 'string' ? host.trim().toLowerCase() : '';
      if (HOST.test(h)) req.headers['x-forwarded-host'] = h;
      const addr = typeof ip === 'string' ? ip.trim() : '';
      if (isIP(addr)) req.headers['x-forwarded-for'] = addr;
    }
    next();
  };
}
