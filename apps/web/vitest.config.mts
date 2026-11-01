import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./', import.meta.url)) },
  },
  test: {
    include: ['**/*.test.{ts,tsx}'],
    environment: 'node',
    exclude: ['node_modules/**', '.next/**'],
    // A file's first test imports and compiles a whole page tree; on a loaded
    // machine (the Docker VM running alongside) that took over the 5 s default.
    testTimeout: 20_000,
  },
});
