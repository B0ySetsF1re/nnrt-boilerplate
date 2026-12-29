import { Test, type TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfigModule, ConfigService } from '../config/index.js';
import { UserEntity } from '../modules/users/entities/index.js';

import { DatabaseModule } from './database.module.js';
import { dataSourceOptions } from './options.js';

describe('DatabaseModule', () => {
  let outside: DataSource;
  let module: TestingModule;

  const start = async (env: Record<string, string>): Promise<void> => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    module = await Test.createTestingModule({ imports: [ConfigModule, DatabaseModule] }).compile();
  };
  const hasData = async (): Promise<boolean> =>
    (await outside.query(`SELECT to_regclass('precious') IS NOT NULL AS found`))[0].found;

  beforeEach(async () => {
    outside = await new DataSource(dataSourceOptions(new ConfigService())).initialize();
    await outside.query('CREATE TABLE IF NOT EXISTS precious (id int)');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await module?.close();
    module = undefined;
    await outside.dropDatabase();
    await outside.destroy();
  });

  it('should refuse to start with drop on in production, and touch nothing', async () => {
    await expect(
      start({
        NODE_ENV: 'production',
        DEPLOY_ENV: 'prod',
        TYPEORM_DROP_SCHEMA: 'true',
        TYPEORM_SYNCHRONIZE: 'false',
      }),
    ).rejects.toThrow(/TYPEORM_DROP_SCHEMA/);
    expect(await hasData()).toBe(true);
  });

  it('should run the startup steps in test mode', async () => {
    await start({ NODE_ENV: 'test', TYPEORM_DROP_SCHEMA: 'true', TYPEORM_SYNCHRONIZE: 'true' });
    expect(await hasData()).toBe(false);
    expect(await module.get(DataSource).getRepository(UserEntity).find()).toMatchObject([
      { email: 'example@e.mail' },
    ]);
  });
});
