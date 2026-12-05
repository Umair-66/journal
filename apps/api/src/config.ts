import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { Global, Module } from '@nestjs/common';
import { apiEnvSchema, withEnvAliases, type ApiEnv } from '@jbi/shared';

export const API_ENV = Symbol('API_ENV');

// Loads the repo-root .env when present (local dev). Variables already set in
// the environment take precedence.
export function loadRootEnvFile(): void {
  const rootEnv = resolve(__dirname, '../../../.env');
  if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
}

// Refuses to boot on a missing or malformed variable, naming every problem.
// The providers' own names are accepted too (ENV_ALIASES).
export function parseApiEnv(source: NodeJS.ProcessEnv): ApiEnv {
  const env = withEnvAliases(source);
  const result = apiEnvSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    // The schema's cross-field rules run only once every field parses; a
    // missing REDIS_URL (needed for QUEUE_DRIVER=bullmq) is named with the rest.
    if ((env.QUEUE_DRIVER ?? 'bullmq') === 'bullmq' && !env.REDIS_URL && !problems.some((p) => p.startsWith('  REDIS_URL'))) {
      problems.push('  REDIS_URL: QUEUE_DRIVER=bullmq needs REDIS_URL (or set QUEUE_DRIVER=none and call /internal/cron)');
    }
    throw new Error(`Invalid api environment:\n${problems.join('\n')}`);
  }
  return result.data;
}

@Global()
@Module({
  providers: [{ provide: API_ENV, useFactory: () => parseApiEnv(process.env) }],
  exports: [API_ENV],
})
export class ConfigModule {}
