import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfigService } from '../../config/index.js';

import { DEFAULT_STORAGE_LIMITS } from '../storage-limits.js';

import { createStorageDriver } from './create-storage-driver.js';
import { LocalDriver } from './local.driver.js';

const loaded = vi.hoisted(() => ({ aws: false }));
vi.mock('@aws-sdk/client-s3', async (original) => {
  loaded.aws = true;
  return original();
});

describe('createStorageDriver', () => {
  const config = new ConfigService();

  afterEach(() => vi.unstubAllEnvs());

  // First, before another test loads the SDK.
  it('should use the disk for local, without loading the AWS SDK', async () => {
    vi.stubEnv('STORE_DRIVER', 'local');
    await rm(config.getDest('STORE_DEST'), { recursive: true, force: true });

    expect(await createStorageDriver(config, DEFAULT_STORAGE_LIMITS)).toBeInstanceOf(LocalDriver);

    expect(existsSync(config.getDest('STORE_DEST'))).toBe(true);
    expect(loaded.aws).toBe(false);
  });

  it('should use the bucket for s3', async () => {
    vi.stubEnv('STORE_DRIVER', 's3');
    vi.stubEnv('S3_BUCKET', '2026');
    vi.stubEnv('STORE_DEST', '');
    const { S3Driver } = await import('./s3.driver.js');

    const driver = await createStorageDriver(config, DEFAULT_STORAGE_LIMITS);

    expect(driver).toBeInstanceOf(S3Driver);
    expect(driver).toHaveProperty('bucket', '2026');
  });

  it('should require a bucket for s3', async () => {
    vi.stubEnv('STORE_DRIVER', 's3');
    vi.stubEnv('S3_BUCKET', '');
    await expect(createStorageDriver(config, DEFAULT_STORAGE_LIMITS)).rejects.toThrow('S3_BUCKET');
  });

  it.each(['', 'S3', 'disk', 'true'])('should refuse STORE_DRIVER=%s', async (value) => {
    vi.stubEnv('STORE_DRIVER', value);
    await expect(createStorageDriver(config, DEFAULT_STORAGE_LIMITS)).rejects.toThrow(
      'STORE_DRIVER',
    );
  });
});
