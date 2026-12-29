import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { Client } from 'pg';
import type { TestProject } from 'vitest/node';

import { ConfigService } from '../../src/config/index.js';

import { workerEnv } from './env.js';

/** Gives every worker an empty database and upload folder, and removes them at the end. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const config = new ConfigService();
  const envs = Array.from({ length: project.config.maxWorkers }, (_, i) => workerEnv(i + 1));

  const query = async (statements: string[]): Promise<void> => {
    const client = new Client({
      host: config.get<string>('TYPEORM_HOST'),
      port: config.get<number>('TYPEORM_PORT'),
      user: config.get<string>('TYPEORM_USERNAME'),
      password: config.get<string>('TYPEORM_PASSWORD'),
      database: config.get<string>('TYPEORM_DATABASE'),
    });
    await client.connect();
    try {
      for (const statement of statements) await client.query(statement);
    } finally {
      await client.end();
    }
  };
  const drops = envs.map((env) => `DROP DATABASE IF EXISTS ${env.TYPEORM_DATABASE} WITH (FORCE)`);
  const stores = join(process.cwd(), 'static_test');

  await query([...drops, ...envs.map((env) => `CREATE DATABASE ${env.TYPEORM_DATABASE}`)]);
  await rm(stores, { recursive: true, force: true });
  for (const env of envs) await mkdir(join(process.cwd(), env.STORE_DEST), { recursive: true });

  return async () => {
    await query(drops);
    await rm(stores, { recursive: true, force: true });
  };
}
