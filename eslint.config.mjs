import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import prettier from 'eslint-config-prettier/flat';
import tseslint from 'typescript-eslint';

export default defineConfig([
  // `src` and `test` are the old app's sources, not yet moved into apps/api.
  globalIgnores(['**/dist/**', '**/.next/**', '**/next-env.d.ts', 'src/**', 'test/**']),
  {
    files: ['apps/web/**/*.{js,jsx,mjs,ts,tsx}'],
    extends: [nextVitals],
    settings: { next: { rootDir: 'apps/web/' } },
  },
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    extends: [tseslint.configs.recommended],
    rules: {
      // Off in the old config too.
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  prettier,
]);
