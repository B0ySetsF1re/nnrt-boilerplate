import { Logger } from '@nestjs/common';
import { compareSync } from 'bcrypt';
import { DataSource } from 'typeorm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfigService } from '../config/index.js';
import { UserEntity } from '../modules/users/entities/index.js';

import { dataSourceOptions } from './options.js';
import { type DatabaseStartup, prepareDatabase, readStartup } from './startup.js';

const KEYS = [
  'NODE_ENV',
  'DEPLOY_ENV',
  'TYPEORM_DROP_SCHEMA',
  'TYPEORM_SYNCHRONIZE',
  'TYPEORM_MIGRATIONS_RUN',
];

/** A config in which, of the variables above, only the given ones are set. */
function env(values: Record<string, string>): ConfigService {
  const config = new ConfigService();
  for (const key of KEYS) vi.stubEnv(key, values[key]);
  return config;
}

const LOCAL = {
  TYPEORM_DROP_SCHEMA: 'true',
  TYPEORM_SYNCHRONIZE: 'true',
  TYPEORM_MIGRATIONS_RUN: 'false',
};

afterEach(() => vi.unstubAllEnvs());

describe('readStartup', () => {
  it('should refuse to drop in production', () => {
    expect(() => readStartup(env({ NODE_ENV: 'production', TYPEORM_DROP_SCHEMA: 'true' }))).toThrow(
      /TYPEORM_DROP_SCHEMA/,
    );
  });

  it('should refuse to drop in a deployed dev environment', () => {
    expect(() =>
      readStartup(env({ NODE_ENV: 'production', DEPLOY_ENV: 'dev', TYPEORM_DROP_SCHEMA: 'true' })),
    ).toThrow(/TYPEORM_DROP_SCHEMA/);
  });

  it.each([{ DEPLOY_ENV: 'prod' }, {}])('should refuse to sync in production: %j', (deploy) => {
    expect(() =>
      readStartup(env({ NODE_ENV: 'production', ...deploy, TYPEORM_SYNCHRONIZE: 'true' })),
    ).toThrow(/TYPEORM_SYNCHRONIZE/);
  });

  it('should only sync in a deployed dev environment', () => {
    expect(
      readStartup(env({ NODE_ENV: 'production', DEPLOY_ENV: 'dev', TYPEORM_SYNCHRONIZE: 'true' })),
    ).toEqual({ drop: false, sync: true, migrate: false, sampleAdmin: false });
  });

  it('should only migrate in production', () => {
    expect(
      readStartup(
        env({ NODE_ENV: 'production', DEPLOY_ENV: 'prod', TYPEORM_MIGRATIONS_RUN: 'true' }),
      ),
    ).toEqual({ drop: false, sync: false, migrate: true, sampleAdmin: false });
  });

  it('should refuse to sync and migrate together', () => {
    expect(() =>
      readStartup(env({ TYPEORM_SYNCHRONIZE: 'true', TYPEORM_MIGRATIONS_RUN: 'true' })),
    ).toThrow(/one of/);
  });

  it.each(['development', 'test'])('should drop, sync and add the sample admin in %s', (mode) => {
    expect(readStartup(env({ NODE_ENV: mode, ...LOCAL }))).toEqual({
      drop: true,
      sync: true,
      migrate: false,
      sampleAdmin: true,
    });
  });

  // Everything that isn't clearly a local app must count as deployed.
  describe.each([
    ['unset', 'prod', undefined],
    ['"prod"', 'prod', 'prod'],
    ['"Production"', 'prod', 'Production'],
    ['"production" with quotes in the value', 'prod', '"production"'],
    ['"production " with a space', 'prod', 'production '],
    ['"development"', 'prod', 'development'],
    ['"test"', 'prod', 'test'],
    ['unset', undefined, undefined],
  ])('NODE_ENV %s, DEPLOY_ENV %s', (_, DEPLOY_ENV, NODE_ENV) => {
    it.each(['TYPEORM_DROP_SCHEMA', 'TYPEORM_SYNCHRONIZE'])('should refuse %s', (key) => {
      expect(() => readStartup(env({ NODE_ENV, DEPLOY_ENV, [key]: 'true' }))).toThrow(
        new RegExp(key),
      );
    });

    it('should not add the sample admin', () => {
      expect(readStartup(env({ NODE_ENV, DEPLOY_ENV })).sampleAdmin).toBe(false);
    });
  });

  it.each(['DEV', 'dev ', '"dev"'])('should not take DEPLOY_ENV %j for dev', (DEPLOY_ENV) => {
    expect(() =>
      readStartup(env({ NODE_ENV: 'production', DEPLOY_ENV, TYPEORM_SYNCHRONIZE: 'true' })),
    ).toThrow(/TYPEORM_SYNCHRONIZE/);
  });

  it('should treat development as deployed when DEPLOY_ENV is dev', () => {
    const deployed = { NODE_ENV: 'development', DEPLOY_ENV: 'dev', TYPEORM_SYNCHRONIZE: 'true' };
    expect(readStartup(env(deployed))).toEqual({
      drop: false,
      sync: true,
      migrate: false,
      sampleAdmin: false,
    });
    expect(() => readStartup(env({ ...deployed, TYPEORM_DROP_SCHEMA: 'true' }))).toThrow(
      /TYPEORM_DROP_SCHEMA/,
    );
  });

  it('should treat an empty DEPLOY_ENV as unset', () => {
    expect(readStartup(env({ NODE_ENV: 'test', DEPLOY_ENV: '', ...LOCAL })).drop).toBe(true);
  });

  it('should do nothing by default', () => {
    expect(readStartup(env({}))).toEqual({
      drop: false,
      sync: false,
      migrate: false,
      sampleAdmin: false,
    });
  });

  it('should refuse a value that is neither true nor false', () => {
    expect(() => readStartup(env({ TYPEORM_DROP_SCHEMA: 'yes' }))).toThrow(
      /TYPEORM_DROP_SCHEMA must be true or false/,
    );
  });
});

describe('prepareDatabase', () => {
  const opened: DataSource[] = [];

  const start = async (startup: DatabaseStartup, options = {}): Promise<DataSource> => {
    const ds = new DataSource({ ...dataSourceOptions(new ConfigService()), ...options } as any);
    opened.push(ds);
    return prepareDatabase(ds, startup);
  };
  const NOTHING = { drop: false, sync: false, migrate: false, sampleAdmin: false };
  const testMode = () => readStartup(env({ NODE_ENV: 'test', ...LOCAL }));
  const deployedDev = () =>
    readStartup(env({ NODE_ENV: 'production', DEPLOY_ENV: 'dev', TYPEORM_SYNCHRONIZE: 'true' }));

  const tables = async (ds: DataSource): Promise<string[]> =>
    (await ds.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`)).map(
      ({ tablename }: { tablename: string }) => tablename,
    );

  beforeEach(async () => {
    // A database as Postgres creates it, without the extension TypeORM installs.
    const ds = await start(NOTHING);
    await ds.dropDatabase();
    await ds.query('DROP EXTENSION IF EXISTS "uuid-ossp" CASCADE');
    await ds.destroy();
  });

  afterEach(async () => {
    for (const ds of opened.splice(0)) if (ds.isInitialized) await ds.destroy();
  });

  it('should add the sample admin in test mode', async () => {
    const ds = await start(testMode());

    const users = await ds
      .getRepository(UserEntity)
      .find({ select: { id: true, email: true, role: true, password: true } });
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ email: 'example@e.mail', role: 'ADMIN' });
    expect(compareSync('password', users[0].password)).toBe(true);
    expect(users[0].cover).toMatchObject({ id: 'f904dcfd-7b1b-4abf-a900-e6ef0d2e44b9' });
  });

  it('should create the tables and no user in a deployed dev environment', async () => {
    const ds = await start(deployedDev());

    expect(await tables(ds)).toEqual(expect.arrayContaining(['users', 'files']));
    expect(await ds.getRepository(UserEntity).count()).toBe(0);
  });

  it('should keep the data when a deployed dev environment restarts', async () => {
    const first = await start(deployedDev());
    await first.getRepository(UserEntity).insert({
      ppid: 'ppid',
      firstName: 'Ann',
      lastName: 'Lee',
      email: 'ann@e.mail',
      password: 'hash',
    });

    const second = await start(deployedDev());

    expect(await second.getRepository(UserEntity).countBy({ email: 'ann@e.mail' })).toBe(1);
  });

  it('should wipe the data when a local app restarts', async () => {
    const first = await start(testMode());
    await first.query('CREATE TABLE leftover (id int)');
    await first.getRepository(UserEntity).update({ firstName: 'John' }, { firstName: 'Changed' });

    const second = await start(testMode());

    expect(await tables(second)).not.toContain('leftover');
    expect(await second.getRepository(UserEntity).find()).toMatchObject([{ firstName: 'John' }]);
  });

  it('should run the project migrations, not the sample admin, in production', async () => {
    class CreateThings1700000000000 {
      async up(runner: any) {
        await runner.query('CREATE TABLE things (id int)');
      }
      async down() {}
    }

    const ds = await start(
      { ...NOTHING, migrate: true },
      { migrations: [CreateThings1700000000000] },
    );

    expect((await tables(ds)).sort()).toEqual(['migrations', 'things']);
  });

  it.each([
    ['test mode', testMode],
    ['deployed dev', deployedDev],
  ])('should let two apps start at once on an empty database: %s', async (_, startup) => {
    const [one, two] = await Promise.all([start(startup()), start(startup())]);

    for (const ds of [one, two]) expect(await tables(ds)).toContain('users');
  });

  it('should close the connection and free the lock when a step fails', async () => {
    class Broken1700000000000 {
      async up() {
        throw new Error('broken migration');
      }
      async down() {}
    }

    await expect(
      start({ ...NOTHING, migrate: true }, { migrations: [Broken1700000000000] }),
    ).rejects.toThrow('broken migration');

    expect(opened.at(-1).isInitialized).toBe(false);
    await expect(start(testMode())).resolves.toBeInstanceOf(DataSource);
  });

  describe('logging', () => {
    const LOCK = 1615673396368;

    afterEach(() => vi.restoreAllMocks());

    it('should say that it waits for another app, and go on when that one is done', async () => {
      const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
      const other = await start(NOTHING);
      expect(log).not.toHaveBeenCalled();
      const runner = other.createQueryRunner();
      await runner.query('SELECT pg_advisory_lock($1)', [LOCK]);

      const waiting = start(testMode());
      await vi.waitFor(() => expect(log).toHaveBeenCalledOnce());
      expect(log).toHaveBeenCalledWith(expect.stringContaining('Waiting'));
      expect(await tables(other)).toEqual([]);

      await runner.query('SELECT pg_advisory_unlock($1)', [LOCK]);
      await runner.release();
      expect(await tables(await waiting)).toContain('users');
    });

    it('should report the step that failed, not the cleaning up after it', async () => {
      class Broken1700000000000 {
        async up(runner: any) {
          // Ends the connection that has the lock, so giving it back fails too.
          await runner.query(`SELECT pg_terminate_backend(pid) FROM pg_locks
            WHERE locktype = 'advisory' AND granted
              AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`);
          throw new Error('broken migration');
        }
        async down() {}
      }
      const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const { destroy } = DataSource.prototype;
      vi.spyOn(DataSource.prototype, 'destroy').mockImplementationOnce(async function () {
        await destroy.call(this);
        throw new Error('cannot close');
      });

      await expect(
        start({ ...NOTHING, migrate: true }, { migrations: [Broken1700000000000] }),
      ).rejects.toThrow('broken migration');

      expect(log.mock.calls).toEqual([
        [expect.stringMatching(/^Could not free the lock: .+/)],
        ['Could not close the connection: Error: cannot close'],
      ]);
    });
  });
});
