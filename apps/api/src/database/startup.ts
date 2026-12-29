import { Logger } from '@nestjs/common';
import type { DataSource, QueryRunner } from 'typeorm';

import { ConfigMode, type ConfigService, readFlag } from '../config/index.js';

import { user1615673396368 as SampleAdmin } from './sample-admin/1615673396368-user.migration.js';

/** What to do to the database on start, in this order. */
export interface DatabaseStartup {
  drop: boolean;
  sync: boolean;
  migrate: boolean;
  sampleAdmin: boolean;
}

/** Any number works, as long as every instance of the app uses the same one. */
const STARTUP_LOCK = 1615673396368;

const logger = new Logger('Database');

/**
 * Reads the startup steps, and refuses the ones that could destroy deployed data. Only an exact
 * NODE_ENV without a DEPLOY_ENV counts as local, so a missing or mistyped value is treated as
 * deployed.
 */
export function readStartup(config: ConfigService): DatabaseStartup {
  const drop = readFlag(config, 'TYPEORM_DROP_SCHEMA');
  const sync = readFlag(config, 'TYPEORM_SYNCHRONIZE');
  const migrate = readFlag(config, 'TYPEORM_MIGRATIONS_RUN');
  const deployEnv = config.getString('DEPLOY_ENV', '');
  const local =
    deployEnv === '' && (config.getMode(ConfigMode.development) || config.getMode(ConfigMode.test));

  if (sync && migrate) {
    throw new Error('Turn on only one of TYPEORM_SYNCHRONIZE and TYPEORM_MIGRATIONS_RUN');
  }
  if (drop && !local) {
    throw new Error(
      'TYPEORM_DROP_SCHEMA is for local use: NODE_ENV must be development or test, and DEPLOY_ENV unset',
    );
  }
  if (sync && !local && deployEnv !== 'dev') {
    throw new Error(
      'TYPEORM_SYNCHRONIZE needs DEPLOY_ENV=dev, or a local app: NODE_ENV development or test, and DEPLOY_ENV unset',
    );
  }

  return { drop, sync, migrate, sampleAdmin: local };
}

/**
 * Connects and runs the startup steps. Several instances can start at once: each waits for the
 * one before it. If a step fails, the connection is closed.
 */
export async function prepareDatabase(
  ds: DataSource,
  { drop, sync, migrate, sampleAdmin }: DatabaseStartup,
): Promise<DataSource> {
  await ds.initialize();
  try {
    // The lock belongs to this one connection. The steps below use others from the pool.
    const lock = ds.createQueryRunner();
    try {
      await takeLock(lock);
      try {
        if (drop) await ds.dropDatabase();
        if (sync) await ds.synchronize();
        if (migrate) await ds.runMigrations();
        if (sampleAdmin) await new SampleAdmin().up(lock);
      } catch (error) {
        await freeLock(lock).catch(logged('Could not free the lock'));
        throw error;
      }
      await freeLock(lock);
    } finally {
      await lock.release();
    }
  } catch (error) {
    await ds.destroy().catch(logged('Could not close the connection'));
    throw error;
  }
  return ds;
}

/** Says so when it has to wait: a long migration of another instance would look like a hang. */
async function takeLock(lock: QueryRunner): Promise<void> {
  const [{ taken }] = await lock.query('SELECT pg_try_advisory_lock($1) AS taken', [STARTUP_LOCK]);
  if (taken) return;
  logger.log('Waiting for another instance to finish preparing the database');
  await lock.query('SELECT pg_advisory_lock($1)', [STARTUP_LOCK]);
}

async function freeLock(lock: QueryRunner): Promise<void> {
  await lock.query('SELECT pg_advisory_unlock($1)', [STARTUP_LOCK]);
}

/** For cleaning up after a failed step: what is thrown must stay the error of that step. */
function logged(what: string): (error: unknown) => void {
  return (error) => logger.error(`${what}: ${error}`);
}
