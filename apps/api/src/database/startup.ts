import type { DataSource } from 'typeorm';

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
      await lock.query('SELECT pg_advisory_lock($1)', [STARTUP_LOCK]);
      try {
        if (drop) await ds.dropDatabase();
        if (sync) await ds.synchronize();
        if (migrate) await ds.runMigrations();
        if (sampleAdmin) await new SampleAdmin().up(lock);
      } finally {
        await lock.query('SELECT pg_advisory_unlock($1)', [STARTUP_LOCK]);
      }
    } finally {
      await lock.release();
    }
  } catch (error) {
    await ds.destroy();
    throw error;
  }
  return ds;
}
