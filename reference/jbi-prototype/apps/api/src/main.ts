import 'reflect-metadata';
import { Module, ForbiddenException, Injectable, NestMiddleware, MiddlewareConsumer, Controller, Get } from '@nestjs/common';
import { NestFactory, APP_GUARD } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { config } from './config';
import { migrate, pool } from './db/db';
import { seed } from './db/seed';
import { AuthGuard, Public } from './common/auth';
import { ensureUploadDir } from './common/files';
import { AuthController } from './modules/auth.controller';
import { PublicController, FilesController } from './modules/public.controller';
import { SubmissionsController } from './modules/submissions.controller';
import { ReviewsController } from './modules/reviews.controller';
import { EditorController } from './modules/editor.controller';
import { AdminController } from './modules/admin.controller';

/** CSRF defence: state-changing requests must carry the X-JBI header, which browsers will not attach cross-site without CORS approval. */
@Injectable()
class CsrfMiddleware implements NestMiddleware {
  use(req: any, _res: any, next: () => void) {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-jbi'] !== '1') throw new ForbiddenException('Missing request header');
    next();
  }
}

@Public()
@Controller('health')
class HealthController {
  @Get()
  async health() {
    await pool.query('SELECT 1');
    return { ok: true };
  }
}

@Module({
  controllers: [HealthController, AuthController, PublicController, FilesController, SubmissionsController, ReviewsController, EditorController, AdminController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }],
})
class AppModule {
  configure(c: MiddlewareConsumer) { c.apply(CsrfMiddleware).forRoutes('*'); }
}

async function bootstrap() {
  ensureUploadDir();
  await migrate();
  await seed();
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  app.use(helmet());
  app.use(cookieParser());
  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  console.log(`[api] listening on ${config.port}`);
}
bootstrap().catch((e) => {
  console.error(e);
  process.exit(1);
});
