import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { workerEnv } from './env.js';

const env = workerEnv(process.env.VITEST_POOL_ID);

// Set before any ConfigService is created, so these win over `.env.test`.
Object.assign(process.env, env);

// Some test files remove the upload folder, and the next one on this worker needs it.
mkdirSync(join(process.cwd(), env.STORE_DEST), { recursive: true });
