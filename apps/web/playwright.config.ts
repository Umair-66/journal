import { defineConfig } from '@playwright/test';

// The browser suite (DELIVERY_PLAN 5, end-to-end). It runs against the local
// stack: `docker compose up -d`, the api on 4000 and the web app on 3000
// (a production build: `pnpm --filter @jbi/web build && pnpm --filter @jbi/web start`).
// It drives the installed Google Chrome, so no browser download is needed.
//
//   pnpm --filter @jbi/web test:e2e
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    channel: 'chrome',
    headless: true,
    baseURL: process.env.WEB ?? 'http://localhost:3000',
    actionTimeout: 20_000,
    navigationTimeout: 60_000,
    trace: 'retain-on-failure',
  },
});
