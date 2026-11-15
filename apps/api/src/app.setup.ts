import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { CSRF_HEADER, SESSION_COOKIE, type ApiEnv } from '@jbi/shared';
import { webProxyHeaders } from './common/web-proxy';
import { JournalsService, type TenantRequest } from './tenancy/tenancy';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Idle keep-alive for the api and web servers (main.ts, the web start
// command): above Caddy's upstream idle timeout.
export const KEEP_ALIVE_TIMEOUT_MS = 125_000;

// Applied identically by main.ts and the integration tests.
export function configureApp(app: INestApplication, env: ApiEnv): void {
  const express = app as NestExpressApplication;
  // Behind the Next.js rewrite locally and Caddy in deployment.
  express.set('trust proxy', 1);
  // Security headers. The api serves JSON and XML, never pages, so the
  // strictest content security policy applies.
  express.use(
    helmet({
      // useDefaults: false, or helmet merges in its page-oriented defaults
      // (script-src 'self', style-src 'unsafe-inline' …), which a JSON api
      // has no use for (Phase 5 finding H-1).
      contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      frameguard: { action: 'deny' },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  express.use(cookieParser());
  // The journal's host and the visitor's address, as the web app on Vercel
  // vouches for them (common/web-proxy.ts). Before anything reads either.
  express.use(webProxyHeaders(env.WEB_PROXY_SECRET));
  // Tenant resolution (Phase 9): req.journal from the Host, before anything
  // else reads the request. An unknown host is answered 404 here.
  express.use(app.get(JournalsService).middleware());

  // CSRF, on every state-changing request, in three layers alongside the
  // SameSite=Lax session cookie:
  //   1. an Origin header, when present, must be the web app's: WEB_URL,
  //      or the very host the request was made to (each journal's site
  //      calls the api on its own domain, Phase 9);
  //   2. a browser that marks the request cross-site (Sec-Fetch-Site) is
  //      refused whatever the Origin says;
  //   3. a browser request that carries the session cookie must also carry
  //      the X-JBI-CSRF header, which only the web app's own script sets
  //      (another site cannot add a custom header without a CORS preflight,
  //      which CORS refuses).
  // Requests with neither Origin nor Sec-Fetch-Site (curl, scripts, OAI
  // harvesters) are not browser CSRF vectors.
  const allowed = new Set([new URL(env.WEB_URL).origin, new URL(env.API_CORS_ORIGIN).origin]);
  const originAllowed = (origin: string, req: TenantRequest) => {
    if (allowed.has(origin)) return true;
    try {
      const url = new URL(origin);
      const journal = req.journal;
      return (
        (env.NODE_ENV !== 'production' || url.protocol === 'https:') &&
        journal !== undefined &&
        url.hostname === req.hostname &&
        (url.hostname === journal.primary_domain || journal.extra_domains.includes(url.hostname))
      );
    } catch {
      return false;
    }
  };
  express.use((req: Request, res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get('origin');
    const site = req.get('sec-fetch-site');
    // Browsers send Origin on every write and Sec-Fetch-Site on every request.
    // (Node's fetch sends Sec-Fetch-Mode, so that header does not mark a browser.)
    const browser = origin !== undefined || site !== undefined;
    const refuse = (message: string) => res.status(403).json({ statusCode: 403, message, code: 'csrf' });
    if (origin && !originAllowed(origin, req as TenantRequest)) return refuse('Cross-origin request refused');
    if (site === 'cross-site') return refuse('Cross-site request refused');
    if (browser && req.cookies?.[SESSION_COOKIE] && req.get(CSRF_HEADER) !== '1') return refuse('Missing CSRF header');
    next();
  });

  app.enableCors({ origin: [...allowed], credentials: true, allowedHeaders: ['content-type', CSRF_HEADER, 'x-journal'] });
  app.enableShutdownHooks();
}
