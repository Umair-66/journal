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
  const result = apiEnvSchema.safeParse(withEnvAliases(source));
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid api environment:\n${problems}`);
  }
  return result.data;
}

@Global()
@Module({
  providers: [{ provide: API_ENV, useFactory: () => parseApiEnv(process.env) }],
  exports: [API_ENV],
})
export class ConfigModule {}
