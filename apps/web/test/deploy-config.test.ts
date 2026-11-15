import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import nextConfig from '../next.config.mjs';

// Vercel deploys apps/web (its Root Directory) from the pnpm workspace.
describe('the Vercel build', () => {
  const vercel = JSON.parse(readFileSync(resolve(__dirname, '../vercel.json'), 'utf8')) as Record<string, string>;

  it('installs from the workspace root and builds the web app with its workspace dependencies', () => {
    expect(vercel.framework).toBe('nextjs');
    expect(vercel.installCommand).toBe('cd ../.. && pnpm install --frozen-lockfile');
    // "@jbi/web..." builds @jbi/shared (its dist is what the web app imports) first.
    expect(vercel.buildCommand).toBe('cd ../.. && pnpm --filter @jbi/web... build');
  });

  // Exit 0 skips the build: only production builds, so a preview can never
  // reach the production api with production's variables.
  it('skips preview builds', () => {
    expect(vercel.ignoreCommand).toBe('[ "$VERCEL_ENV" != "production" ]');
  });

  // Google Scholar reads citation_* tags from server-rendered HTML; a static
  // export would freeze pages at build time and drop the per-journal host.
  it('stays server-rendered: no static export', () => {
    expect((nextConfig as { output?: string }).output).not.toBe('export');
  });
});
