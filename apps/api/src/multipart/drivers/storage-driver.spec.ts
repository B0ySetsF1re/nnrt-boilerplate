import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';

import { NotFoundException } from '@nestjs/common';
import { ErrorTypeEnum } from '@repo/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeS3 } from '../../../test/utils/index.js';

import { LocalDriver } from './local.driver.js';
import { S3Driver } from './s3.driver.js';
import type { StorageDriver } from './storage-driver.js';

const s3 = new FakeS3();
let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'nftbp-driver-'));
  await s3.start();
});
beforeEach(() => s3.reset());
afterAll(async () => {
  await s3.stop();
  await rm(folder, { recursive: true });
});

const notFound = new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);
const newKey = () => randomBytes(16).toString('hex');
/** In chunks of 64 KiB, like a request. */
const streamOf = (content: Buffer) =>
  Readable.from(
    (function* () {
      for (let at = 0; at < content.length; at += 65536) yield content.subarray(at, at + 65536);
    })(),
  );

describe.each<[string, () => StorageDriver, () => string[]]>([
  [
    'LocalDriver',
    () => new LocalDriver(join(folder, 'store')),
    () => readdirSync(folder + '/store'),
  ],
  ['S3Driver', () => new S3Driver(s3.client, s3.bucket), () => [...s3.objects.keys()]],
])('%s', (_name, create, stored) => {
  let driver: StorageDriver;

  beforeEach(() => {
    driver = create();
  });

  // S3 takes more than 5 MiB in parts.
  it.each([0, 1, 5_000_000, 12_000_000])('should read back the %i bytes it wrote', async (size) => {
    const key = newKey();
    const content = randomBytes(size);

    await driver.write(key, streamOf(content), 'image/png');

    expect(stored()).toContain(key);
    expect((await buffer(await driver.read(key))).equals(content)).toBe(true);
  });

  it('should remove a file', async () => {
    const key = newKey();
    await driver.write(key, streamOf(Buffer.from('a')), 'image/png');

    await driver.remove(key);

    expect(stored()).not.toContain(key);
    await expect(driver.read(key)).rejects.toEqual(notFound);
  });

  it('should reject reading or removing a missing file', async () => {
    await expect(driver.read(newKey())).rejects.toEqual(notFound);
    await expect(driver.remove(newKey())).rejects.toEqual(notFound);
  });

  it.each([1000, 12_000_000])(
    'should leave nothing behind when the body fails after %i bytes',
    async (size) => {
      const key = newKey();
      const error = new Error('connection lost');
      const body = Readable.from(
        (async function* () {
          yield* streamOf(randomBytes(size));
          throw error;
        })(),
      );

      await expect(driver.write(key, body, 'image/png')).rejects.toBe(error);

      expect(stored()).not.toContain(key);
      expect(s3.openUploads.size).toBe(0);
    },
  );
});

describe('LocalDriver', () => {
  it('should create its folder', () => {
    const store = join(folder, 'new', 'store');
    new LocalDriver(store);
    expect(existsSync(store)).toBe(true);
    expect(() => new LocalDriver(store)).not.toThrow();
  });

  it.each(['../secret', '/etc/hosts', 'a/b', '..', '.', ''])(
    'should not leave its folder for the key %j',
    async (key) => {
      const store = join(folder, 'inner');
      const driver = new LocalDriver(store);
      await new LocalDriver(folder).write('secret', streamOf(Buffer.from('a')));

      await expect(driver.read(key)).rejects.toEqual(notFound);
      await expect(driver.remove(key)).rejects.toEqual(notFound);
      await expect(driver.write(key, streamOf(Buffer.from('b')))).rejects.toThrow();

      expect((await buffer(await new LocalDriver(folder).read('secret'))).toString()).toBe('a');
      expect(readdirSync(store)).toEqual([]);
    },
  );

  it('should not call another error "not found"', async () => {
    const driver = new LocalDriver(join(folder, 'errors'));
    // Longer than a file name may be.
    const key = 'a'.repeat(300);
    await expect(driver.read(key)).rejects.toMatchObject({ code: 'ENAMETOOLONG' });
    await expect(driver.remove(key)).rejects.toMatchObject({ code: 'ENAMETOOLONG' });
  });
});

describe('S3Driver', () => {
  it('should store the content type', async () => {
    const driver = new S3Driver(s3.client, s3.bucket);
    await driver.write('key', streamOf(Buffer.from('a')), 'image/png');
    expect(s3.objects.get('key').type).toBe('image/png');
  });

  it.each([
    { status: 403, code: 'AccessDenied' },
    { status: 404, code: 'NoSuchBucket' },
    { status: 500, code: 'InternalError' },
  ])('should not call $code "not found"', async (failure) => {
    const driver = new S3Driver(s3.client, s3.bucket);
    s3.failure = () => failure;

    for (const call of [() => driver.read('key'), () => driver.remove('key')]) {
      const error: any = await call().catch((e) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(NotFoundException);
      expect(error.$metadata.httpStatusCode).toBe(failure.status);
    }
    await expect(driver.write('key', streamOf(Buffer.from('a')), 'image/png')).rejects.toThrow();
  });

  it('should not call a network error "not found"', async () => {
    const stopped = await new FakeS3().start();
    await stopped.stop();
    const driver = new S3Driver(stopped.client, stopped.bucket);
    await expect(driver.read('key')).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    await expect(driver.remove('key')).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });

  it('should leave no parts behind when S3 refuses to finish an upload', async () => {
    const driver = new S3Driver(s3.client, s3.bucket);
    let posts = 0;
    s3.failure = (request) =>
      request === 'POST key' && ++posts === 2 ? { status: 403, code: 'AccessDenied' } : undefined;

    const body = streamOf(randomBytes(12_000_000));
    await expect(driver.write('key', body, 'image/png')).rejects.toThrow();

    expect(s3.objects.size).toBe(0);
    expect(s3.openUploads.size).toBe(0);
  });

  it('should remove a file that S3 stored without saying so', async () => {
    const driver = new S3Driver(s3.client, s3.bucket);
    s3.answerPut = (response) => response.destroy();

    await expect(
      driver.write('key', streamOf(Buffer.from('a')), 'image/png'),
    ).rejects.toMatchObject({ code: 'ECONNRESET' });

    expect(s3.requests).toEqual(['PUT key', 'DELETE key']);
    expect(s3.objects.size).toBe(0);
  });

  it('should let go of the connection when a download is given up', async () => {
    const driver = new S3Driver(s3.client, s3.bucket);
    await driver.write('key', streamOf(randomBytes(4_000_000)), 'image/png');
    s3.sendBody = (response, body) => response.write(body.subarray(0, 1_000_000));
    const body = await driver.read('key');
    expect(s3.answering).toBe(1);

    body.destroy();

    await vi.waitFor(() => expect(s3.answering).toBe(0));
  });
});
