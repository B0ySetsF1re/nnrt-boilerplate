import { DataSource } from 'typeorm';

import { ConfigService } from '../config/index.js';

import { dataSourceOptions } from './options.js';

/** For the TypeORM CLI, see the `migration:*` scripts. */
export default new DataSource(dataSourceOptions(new ConfigService()));
