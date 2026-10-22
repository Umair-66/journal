import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { loadRootEnvFile, parseApiEnv } from './config';

async function bootstrap(): Promise<void> {
  loadRootEnvFile();
  const env = parseApiEnv(process.env);

  const app = await NestFactory.create(AppModule);
  configureApp(app, env);

  await app.listen(env.API_PORT);
  Logger.log(`api listening on http://localhost:${env.API_PORT}`, 'Bootstrap');
}

void bootstrap();
