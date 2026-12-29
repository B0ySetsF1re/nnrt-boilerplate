import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { ConsoleLogger } from '@nestjs/common';

import { workerEnv } from './env.js';

const env = workerEnv(process.env.VITEST_POOL_ID);

// Set before any ConfigService is created, so these win over `.env.test`.
Object.assign(process.env, env);

// Some test files remove the upload folder, and the next one on this worker needs it.
mkdirSync(join(process.cwd(), env.STORE_DEST), { recursive: true });

// Nest writes past the console, where `silent` in vitest.config.ts can't hold it back.
const logger = new ConsoleLogger({ forceConsole: true });
for (const level of ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'] as const) {
  ConsoleLogger.prototype[level] = logger[level].bind(logger);
}
