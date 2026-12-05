import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { apiEnvSchema, ENV_ALIASES } from '@jbi/shared';

// The free deployment's files: render.yaml (Render Blueprint) and
// Dockerfile.api. Docker itself is exercised by building the image.
const ROOT = resolve(__dirname, '../../..');
const render = readFileSync(resolve(ROOT, 'render.yaml'), 'utf8');
const dockerfile = readFileSync(resolve(ROOT, 'Dockerfile.api'), 'utf8');
const keys = [...render.matchAll(/^\s*- key: ([A-Z0-9_]+)\s*$/gm)].map((m) => m[1]!);

describe('render.yaml', () => {
  it('is one free web service in Singapore, built from Dockerfile.api, health-checked at /health', () => {
    expect(render.match(/^\s+- type: /gm)).toHaveLength(1);
    expect(render).toMatch(/^\s+- type: web$/m);
    expect(render).toMatch(/^\s+runtime: docker$/m);
    expect(render).toMatch(/^\s+plan: free$/m);
    expect(render).toMatch(/^\s+region: singapore$/m);
    expect(render).toMatch(/^\s+dockerfilePath: \.\/Dockerfile\.api$/m);
    expect(render).toMatch(/^\s+healthCheckPath: \/health$/m);
  });

  it('names every variable the api cannot start without, and holds no values', () => {
    const named = new Set([...keys, ...keys.map((k) => ENV_ALIASES[k]).filter(Boolean)]);
    const required = Object.entries(apiEnvSchema.shape)
      .filter(([, schema]) => !schema.safeParse(undefined).success)
      .map(([key]) => key);
    expect(required.filter((k) => !named.has(k))).toEqual([]);
    // Production needs these too (checked after parsing), and the free
    // deployment runs its jobs in the api.
    for (const k of ['NODE_ENV', 'WEB_PROXY_SECRET', 'RUN_WORKER_IN_PROCESS', 'SMTP_USER', 'SMTP_PASS']) expect(keys).toContain(k);
    expect(new Set(keys).size).toBe(keys.length);
    expect(render).not.toMatch(/^\s+value:/m);
    expect(render.match(/^\s+sync: false$/gm)).toHaveLength(keys.length);
  });
});

describe('Dockerfile.api', () => {
  it('builds on Node 22 with pnpm, only the api and what it needs, and migrates before it starts', () => {
    expect(dockerfile).toMatch(/^FROM node:22-alpine AS build$/m);
    expect(dockerfile).toContain('corepack prepare pnpm@');
    expect(dockerfile).toContain('pnpm install --frozen-lockfile --filter "@jbi/api..." --filter "@jbi/db..."');
    expect(dockerfile).toContain('pnpm --filter "@jbi/api..." build');
    expect(dockerfile).not.toMatch(/^COPY apps\/web /m); // only its package.json, for the lockfile
    const cmd = dockerfile.match(/^CMD (.*)$/m)![1]!;
    expect(cmd.indexOf('src/cli.ts')).toBeGreaterThan(-1);
    expect(cmd.indexOf('src/cli.ts')).toBeLessThan(cmd.indexOf('apps/api/dist/main.js'));
    expect(cmd).toContain('&&'); // the api does not start when a migration fails
  });
});

// The api as Vercel functions (apps/api/vercel.json): Vercel refuses a
// buildCommand over 256 characters and a function package with files under
// a symlinked path (pnpm's node_modules) — both happened once.
describe('apps/api/vercel.json', () => {
  const vercel = JSON.parse(readFileSync(resolve(ROOT, 'apps/api/vercel.json'), 'utf8')) as {
    buildCommand: string;
    installCommand: string;
    rewrites: { source: string; destination: string }[];
    crons: { path: string; schedule: string }[];
    functions: Record<string, { maxDuration: number; includeFiles?: string }>;
    regions: string[];
  };
  const script = readFileSync(resolve(ROOT, 'apps/api/scripts/vercel-build.sh'), 'utf8');

  it('stays inside Vercel’s limits', () => {
    expect(vercel.buildCommand.length).toBeLessThanOrEqual(256);
    expect(vercel.installCommand.length).toBeLessThanOrEqual(256);
    for (const fn of Object.values(vercel.functions)) expect(fn.includeFiles ?? '').not.toMatch(/node_modules/);
  });

  it('routes every path to the one function, runs the cron daily, and builds then migrates', () => {
    expect(vercel.rewrites).toEqual([{ source: '/(.*)', destination: '/api' }]);
    expect(vercel.functions['api/index.ts']!.maxDuration).toBe(60);
    expect(vercel.crons).toEqual([{ path: '/internal/cron', schedule: expect.stringMatching(/^\S+ \S+ \* \* \*$/) }]);
    expect(vercel.buildCommand).toBe('sh scripts/vercel-build.sh');
    expect(script).toContain('set -e');
    expect(script.indexOf('pnpm --filter "@jbi/api..." build')).toBeLessThan(script.indexOf('pnpm db:migrate'));
    expect(script).toContain('cp -R packages/shared/schemas/crossref apps/api/dist/crossref-schemas');
  });
});
