import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Loads the repo-root .env when present. Variables already set in the
// environment (e.g. by CI) take precedence.
export function databaseUrl(): string {
  const rootEnv = resolve(import.meta.dirname, '../../../.env');
  if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set. Copy .env.example to .env or export it.');
  }
  return url;
}
