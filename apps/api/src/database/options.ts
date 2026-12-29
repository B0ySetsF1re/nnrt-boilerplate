import { readFileSync } from 'node:fs';

import type { DataSourceOptions } from 'typeorm';

import { type ConfigService, readFlag } from '../config/index.js';
import { FileEntity } from '../modules/files/entities/index.js';
import { UserEntity } from '../modules/users/entities/index.js';

/**
 * The connection, for the app and for the TypeORM CLI. Drop, sync and migrations are always off
 * here: TypeORM would run them in an order that fails on an empty database, and without a lock.
 * `prepareDatabase` runs them instead.
 */
export function dataSourceOptions(config: ConfigService): DataSourceOptions {
  return {
    type: config.get<'postgres'>('TYPEORM_TYPE'),
    host: config.get<string>('TYPEORM_HOST'),
    port: config.get<number>('TYPEORM_PORT'),
    username: config.get<string>('TYPEORM_USERNAME'),
    password: config.get<string>('TYPEORM_PASSWORD'),
    database: config.get<string>('TYPEORM_DATABASE'),
    ssl: readFlag(config, 'TYPEORM_SSL') && {
      ca: readFileSync(config.get<string>('TYPEORM_SSL_CA'), 'utf8'),
      rejectUnauthorized: true,
    },
    cache: config.get<boolean>('TYPEORM_CACHE'),
    logging: config.get<boolean | 'all'>('TYPEORM_LOGGING'),
    dropSchema: false,
    synchronize: false,
    migrationsRun: false,
    entities: [UserEntity, FileEntity],
    migrations: [`${import.meta.dirname}/migrations/*.js`],
  };
}
