import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import nextConfig, { vercelEnvProblems } from '../next.config.mjs';

// Vercel deploys apps/web (its Root Directory) from the pnpm workspace.
describe('the Vercel build', () => {
  const vercel = JSON.parse(readFileSync(resolve(__dirname, '../vercel.json'), 'utf8')) as Record<string, string>;

  it('installs from the workspace root and builds the web app with its workspace dependencies', () => {
    expect(vercel.framework).toBe('nextjs');
    expect(vercel.installCommand).toBe('cd ../.. && pnpm install --frozen-lockfile');
    // "@jbi/web..." builds @jbi/shared (its dist is what the web app imports) first.
    expect(vercel.buildCommand).toBe('cd ../.. && pnpm --filter @jbi/web... build');
  });

  // An Ignored Build Step meant to skip previews skipped production builds
  // too on Vercel (every deployment canceled). Previews are kept away from
  // the production api by its variables being set for Production only
  // (deploy/VERCEL_ENV.md), not by skipping builds.
  it('has no Ignored Build Step', () => {
    expect(vercel.ignoreCommand).toBeUndefined();
  });

  // Google Scholar reads citation_* tags from server-rendered HTML; a static
  // export would freeze pages at build time and drop the per-journal host.
  it('stays server-rendered: no static export', () => {
    expect((nextConfig as { output?: string }).output).not.toBe('export');
  });
});

// A Vercel production build fails, keeping the previous deployment live,
// when deploy/VERCEL_ENV.md's variables are missing or wrong.
describe('vercelEnvProblems', () => {
  const good = {
    API_URL: 'https://api.jbi-platform.example',
    NEXT_PUBLIC_SITE_URL: 'https://jbi-platform.example',
    PUBLIC_FILES_URL: 'https://files.jbi-platform.example/jbi-public',
    PLATFORM_DOMAIN: 'jbi-platform.example',
    WEB_PROXY_SECRET: 's'.repeat(64),
  };

  it('passes a complete production environment', () => {
    expect(vercelEnvProblems(good)).toEqual([]);
  });

  it('names each missing or wrong variable', () => {
    expect(vercelEnvProblems({})).toHaveLength(5);
    expect(vercelEnvProblems({ ...good, WEB_PROXY_SECRET: undefined })).toEqual([expect.stringContaining('WEB_PROXY_SECRET is not set')]);
    expect(vercelEnvProblems({ ...good, WEB_PROXY_SECRET: `${'a'.repeat(32)},${'b'.repeat(32)}` })).toEqual([expect.stringContaining('holds a list')]);
    expect(vercelEnvProblems({ ...good, API_URL: 'http://api.jbi-platform.example' })).toEqual([expect.stringContaining('must be https')]);
    expect(vercelEnvProblems({ ...good, API_URL: 'https://localhost:4000' })).toEqual([expect.stringContaining('points at this machine')]);
    expect(vercelEnvProblems({ ...good, PLATFORM_DOMAIN: 'localhost' })).toEqual([expect.stringContaining('PLATFORM_DOMAIN')]);
  });
});
