import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp, KEEP_ALIVE_TIMEOUT_MS } from './app.setup';
import { loadRootEnvFile, parseApiEnv } from './config';

async function bootstrap(): Promise<void> {
  loadRootEnvFile();
  const env = parseApiEnv(process.env);

  // rawBody: Stripe's webhook signature is over the exact bytes sent.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  configureApp(app, env);

  await app.listen(env.API_PORT);
  // Idle keep-alive longer than Caddy's (about two minutes), so the proxy, not
  // Node, closes idle connections. Node's 5 s default let Caddy reuse a socket
  // Node had just closed: an intermittent 502 (Phase 5, finding H-5).
  const server = app.getHttpServer();
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = KEEP_ALIVE_TIMEOUT_MS + 1000;
  Logger.log(`api listening on http://localhost:${env.API_PORT}`, 'Bootstrap');
}

void bootstrap();
