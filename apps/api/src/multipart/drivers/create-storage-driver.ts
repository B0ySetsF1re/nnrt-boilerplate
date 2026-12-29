import type { ConfigService } from '../../config/index.js';

import type { StorageLimits } from '../storage-limits.js';

import { LocalDriver } from './local.driver.js';
import type { StorageDriver } from './storage-driver.js';

/** The back end that STORE_DRIVER names. The AWS SDK is only loaded for s3. */
export async function createStorageDriver(
  config: ConfigService,
  limits: StorageLimits,
): Promise<StorageDriver> {
  const name = config.getString('STORE_DRIVER');
  switch (name) {
    case 'local':
      return new LocalDriver(config.getDest('STORE_DEST'));
    case 's3': {
      const bucket = config.getString('S3_BUCKET');
      const { S3Driver } = await import('./s3.driver.js');
      // Region and credentials come from the environment, when deployed from the task role.
      return new S3Driver(bucket, limits);
    }
    default:
      throw new TypeError(`STORE_DRIVER must be local or s3, not ${name}`);
  }
}
