import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource, type DataSourceOptions } from 'typeorm';

import { ConfigService } from '../config/index.js';

import { dataSourceOptions } from './options.js';
import { type DatabaseStartup, prepareDatabase, readStartup } from './startup.js';

/**
 * [description]
 */
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      // `startup` is read here, not in the factory below, so that a refused combination stops the
      // app at once. Errors in that factory are retried.
      useFactory: (config: ConfigService) => ({
        ...dataSourceOptions(config),
        startup: readStartup(config),
      }),
      dataSourceFactory: ({
        startup,
        ...options
      }: DataSourceOptions & { startup: DatabaseStartup }) =>
        prepareDatabase(new DataSource(options), startup),
    }),
  ],
})
export class DatabaseModule {}
