import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.e2e-spec.ts'],
    globalSetup: ['test/setup/e2e.ts'],
    // Some files start an API of their own, and one a Postgres container.
    hookTimeout: 90_000,
    testTimeout: 30_000,
  },
});
