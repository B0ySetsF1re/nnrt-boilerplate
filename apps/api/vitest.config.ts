import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    // Vitest's own transform doesn't write the decorator metadata that Nest and TypeORM read.
    swc.vite({ module: { type: 'es6' } }),
  ],
  test: {
    include: ['src/**/*.spec.ts'],
    globalSetup: ['test/setup/global.ts'],
    setupFiles: ['test/setup/worker.ts'],
    // Many tests provoke errors that the API logs. Only a test that fails shows its log.
    silent: 'passed-only',
  },
});
