import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { TestProject } from 'vitest/node';

import { runStatements } from './database.js';
import { workerEnv } from './env.js';

/** Gives every worker an empty database and upload folder, and removes them at the end. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const envs = Array.from({ length: project.config.maxWorkers }, (_, i) => workerEnv(i + 1));
  const drops = envs.map((env) => `DROP DATABASE IF EXISTS ${env.TYPEORM_DATABASE} WITH (FORCE)`);
  const stores = join(process.cwd(), 'static_test');

  await runStatements([...drops, ...envs.map((env) => `CREATE DATABASE ${env.TYPEORM_DATABASE}`)]);
  await rm(stores, { recursive: true, force: true });
  for (const env of envs) await mkdir(join(process.cwd(), env.STORE_DEST), { recursive: true });

  return async () => {
    await runStatements(drops);
    await rm(stores, { recursive: true, force: true });
  };
}
