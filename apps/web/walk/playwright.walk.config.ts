import { defineConfig } from '@playwright/test';

// The manual walk-through (TEST_REPORT.md), against the running local stack.
// Flows run in file order, one at a time; a failed step is recorded and the
// flow carries on, so the report shows every result.
export default defineConfig({
  testDir: '.',
  testMatch: '*.walk.ts',
  timeout: 600_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  use: {
    channel: 'chrome',
    headless: true,
    baseURL: process.env.WEB ?? 'http://localhost:3000',
    actionTimeout: 15_000,
    navigationTimeout: 60_000,
    viewport: { width: 1280, height: 900 },
  },
});
