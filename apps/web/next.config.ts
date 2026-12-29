import path from 'node:path';

import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

export default function config(phase: string): NextConfig {
  const next: NextConfig = {
    output: 'standalone',
    // The workspace root, so the standalone server gets the packages installed there.
    outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
    // Both off, or `next dev` writes its own AGENTS.md here.
    agentRules: false,
    experimental: { agentUpgrade: false },
  };

  // Deployed, the load balancer sends /api to the API. In development Next does, so the browser
  // sees one origin there too.
  const apiUrl = process.env.API_URL?.replace(/\/+$/, '');
  if (phase === PHASE_DEVELOPMENT_SERVER && apiUrl) {
    next.rewrites = async () => [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }];
  }
  return next;
}
