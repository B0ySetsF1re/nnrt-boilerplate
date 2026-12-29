import { workerEnv } from './env.js';

// Set before any ConfigService is created, so these win over `.env.test`.
Object.assign(process.env, workerEnv(process.env.VITEST_POOL_ID));
