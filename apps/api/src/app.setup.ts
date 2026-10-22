import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import type { ApiEnv } from '@agriome/shared';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Applied identically by main.ts and the integration tests.
export function configureApp(app: INestApplication, env: ApiEnv): void {
  const express = app as NestExpressApplication;
  // Behind the Next.js rewrite locally and Caddy in deployment.
  express.set('trust proxy', 1);
  express.use(cookieParser());

  // CSRF defence alongside SameSite=Lax cookies: a state-changing request that
  // carries an Origin header must come from the web app. Requests without an
  // Origin header (curl, server-to-server) are not browser CSRF vectors.
  const allowed = new Set([new URL(env.WEB_URL).origin, new URL(env.API_CORS_ORIGIN).origin]);
  express.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.get('origin');
    if (!SAFE_METHODS.has(req.method) && origin && !allowed.has(origin)) {
      res.status(403).json({ statusCode: 403, message: 'Cross-origin request refused' });
      return;
    }
    next();
  });

  app.enableCors({ origin: [...allowed], credentials: true });
  app.enableShutdownHooks();
}
