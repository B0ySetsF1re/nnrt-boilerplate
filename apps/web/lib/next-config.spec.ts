import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import config from '../next.config.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('next.config', () => {
  it.each(['', '/', '//'])('sends /api to API_URL with "%s" at its end', async (slash) => {
    vi.stubEnv('API_URL', `http://localhost:8080${slash}`);

    await expect(config(PHASE_DEVELOPMENT_SERVER).rewrites?.()).resolves.toEqual([
      { source: '/api/:path*', destination: 'http://localhost:8080/api/:path*' },
    ]);
  });
});
