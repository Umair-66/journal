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

// The web app's own origins: WEB_URL and every API_CORS_ORIGIN entry.
export function webOrigins(env: Pick<ApiEnv, 'WEB_URL' | 'API_CORS_ORIGIN'>): Set<string> {
  return new Set([env.WEB_URL, ...env.API_CORS_ORIGIN.split(',')].map((o) => o.trim()).filter(Boolean).map((o) => new URL(o).origin));
}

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
  // session cookie's SameSite:
  //   1. an Origin header, when present, must be the web app's (WEB_URL,
  //      API_CORS_ORIGIN) or one of the request's journal's own domains —
  //      each journal's site calls the api through its own domain (Phase 9),
  //      or, cross-origin, the api's host from that domain;
  //   2. a browser that marks the request cross-site (Sec-Fetch-Site) must
  //      name an Origin that passed layer 1. The web app and the api are
  //      different sites wherever they are hosted apart (*.vercel.app and
  //      *.onrender.com on the free path; a journal's own domain and
  //      api.<platform domain>), and browsers set Origin themselves: a page
  //      cannot claim another's;
  //   3. a browser request that carries the session cookie must also carry
  //      the X-JBI-CSRF header, which only the web app's own script sets
  //      (another site cannot add a custom header without a CORS preflight,
  //      which CORS refuses).
  // Requests with neither Origin nor Sec-Fetch-Site (curl, scripts, OAI
  // harvesters) are not browser CSRF vectors.
  const allowed = webOrigins(env);
  const journals = app.get(JournalsService);
  const httpsOrDev = (url: URL) => env.NODE_ENV !== 'production' || url.protocol === 'https:';
  const originAllowed = (origin: string, req: TenantRequest) => {
    if (allowed.has(origin)) return true;
    try {
      const url = new URL(origin);
      const journal = req.journal;
      return httpsOrDev(url) && journal !== undefined && (url.hostname === journal.primary_domain || journal.extra_domains.includes(url.hostname));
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
    // Cross-site, only with an Origin already validated above.
    if (site === 'cross-site' && !origin) return refuse('Cross-site request refused');
    if (browser && req.cookies?.[SESSION_COOKIE] && req.get(CSRF_HEADER) !== '1') return refuse('Missing CSRF header');
    next();
  });

  // CORS, with credentials: the web app's origins, every subdomain of the
  // platform's domain, and every journal's own domain (not a cancelled
  // journal's), looked up as the browser asks.
  const corsAllowed = async (origin: string): Promise<boolean> => {
    if (allowed.has(origin)) return true;
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      return false;
    }
    if (!httpsOrDev(url) || url.origin !== origin) return false;
    if (url.hostname.endsWith(`.${env.PLATFORM_DOMAIN}`)) return true;
    const journal = await journals.byDomain(url.hostname);
    return journal !== undefined && journal.status !== 'cancelled';
  };
  app.enableCors({
    origin: (origin: string | undefined, done: (error: Error | null, allow?: boolean) => void) => {
      if (!origin) return done(null, false);
      corsAllowed(origin).then((ok) => done(null, ok), (error: Error) => done(error));
    },
    credentials: true,
    allowedHeaders: ['content-type', CSRF_HEADER, 'x-journal'],
    exposedHeaders: ['content-disposition'],
    maxAge: 600,
  });
  app.enableShutdownHooks();
}
