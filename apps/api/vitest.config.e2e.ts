import { defineConfig } from 'vitest/config';

if (!process.env.API_BASE_URL) {
  throw new Error(
    'API_BASE_URL is not set. Start an API and set it, for example to http://localhost:8080/api/v1',
  );
}

export default defineConfig({
  test: {
    include: ['test/**/*.e2e-spec.ts'],
  },
});
