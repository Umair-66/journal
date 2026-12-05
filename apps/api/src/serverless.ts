import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadRootEnvFile, parseApiEnv } from './config';

// The api as one serverless function (Vercel: apps/api/api/index.ts, every
// path rewritten to it by apps/api/vercel.json). The Nest application is
// built once per function instance, on the first request, and reused by
// every request that instance serves; Express (Nest's own adapter) handles
// the request. Configured exactly as main.ts configures the server: tenancy,
// the web app's proxy headers, CSRF, CORS, cookies.
//
// What is different on a function (deploy/DEPLOY_FREE.md): no Redis
// (QUEUE_DRIVER=none; Vercel Cron calls /internal/cron), one database
// connection behind the transaction pooler (DATABASE_POOL_MAX=1), uploads
// straight to storage (UPLOADS_DIRECT=true), and mail sent before the
// response, as it always is. Migrations run in the build, not here.

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let ready: Promise<{ app: INestApplication; handle: Handler }> | undefined;

async function boot(): Promise<{ app: INestApplication; handle: Handler }> {
  loadRootEnvFile();
  const env = parseApiEnv(process.env);
  // rawBody: Stripe's webhook signature is over the exact bytes sent.
  const app = await NestFactory.create(AppModule, { rawBody: true, logger: ['error', 'warn', 'log'] });
  configureApp(app, env);
  await app.init();
  return { app, handle: app.getHttpAdapter().getInstance() as Handler };
}

export async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  // A failed boot is not cached: the next request tries again.
  ready ??= boot().catch((error: unknown) => {
    ready = undefined;
    throw error;
  });
  const { handle } = await ready;
  handle(req, res);
}

export default handler;

// For tests: the instance's application, booted if need be.
export async function serverlessApp(): Promise<INestApplication> {
  ready ??= boot();
  return (await ready).app;
}
