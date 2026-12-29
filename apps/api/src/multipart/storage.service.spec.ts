import { once } from 'node:events';
import * as fs from 'node:fs';
import { createServer, get } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as stream from 'node:stream';

import {
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { ErrorTypeEnum } from '@repo/contracts';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import * as utils from '../../test/utils/index.js';
import { ConfigModule, ConfigService } from '../config/index.js';

import { STORAGE_DRIVER, createStorageDriver, type StorageDriver } from './drivers/index.js';
import { S3Driver } from './drivers/s3.driver.js';
import { DEFAULT_STORAGE_LIMITS, STORAGE_LIMITS } from './storage-limits.js';
import { StorageService } from './storage.service.js';
import { UploadedFile } from './dto/index.js';

const configService = new ConfigService();
const destination = configService.getDest('STORE_DEST');
const s3 = new utils.FakeS3();

beforeAll(async () => {
  fs.rmSync(destination, { recursive: true, force: true });
  await s3.start();
});

afterAll(() => s3.stop());

const createService = async (driver: StorageDriver): Promise<StorageService> => {
  const module: TestingModule = await Test.createTestingModule({
    imports: [ConfigModule],
    providers: [
      StorageService,
      { provide: STORAGE_DRIVER, useValue: driver },
      { provide: STORAGE_LIMITS, useValue: DEFAULT_STORAGE_LIMITS },
    ],
  }).compile();
  return module.get<StorageService>(StorageService);
};

/** A stream that is cut at the size limit, as Multer's parser does it. */
const truncatedFile = (size: number): stream.Readable & { truncated?: boolean } => {
  const file = stream.Readable.from([Buffer.alloc(size)]);
  return Object.assign(file, { truncated: false }).once('end', () => {
    file['truncated'] = true;
  });
};

describe.each([
  [
    'local',
    () => createStorageDriver(configService, DEFAULT_STORAGE_LIMITS),
    () => fs.readdirSync(destination),
  ],
  [
    's3',
    async () => new S3Driver(s3.bucket, DEFAULT_STORAGE_LIMITS, s3.config),
    () => [...s3.objects.keys()],
  ],
])('StorageService createOne: %s', (_name, createDriver, stored) => {
  let service: StorageService;

  beforeEach(async () => {
    fs.rmSync(destination, { recursive: true, force: true });
    s3.reset();
    service = await createService(await createDriver());
  });

  it('should be create file', async () => {
    const data = utils.createMockFileMeta({ filename: 'фото.PNG' });

    const response = await service.createOne(data as any);

    expect(response).toBeInstanceOf(UploadedFile);
    expect(response).toEqual({
      title: 'фото.PNG',
      extname: '.PNG',
      filename: expect.stringMatching(/^[0-9a-f]{32}$/),
      mimetype: 'image/png',
      encoding: '7bit',
      fileSize: '64',
    });
    expect(stored()).toEqual([response.filename]);
    const sent = utils.createRepMock('image/png');
    await service.selectOne(sent, response);
    expect(sent.body.equals(data.buffer)).toBe(true);
  });

  it('should fail with the error of the file and store nothing', async () => {
    const { filename, encoding, mimetype } = utils.createMockFileMeta();
    const error = new Error('Request closed');
    const file = new stream.Readable();
    file.destroy(error);
    await expect(service.createOne({ file, filename, encoding, mimetype })).rejects.toBe(error);
    expect(stored()).toEqual([]);
  });

  it.each([100, 6_000_000])(
    'should be return payload too large exception: %i bytes',
    async (size) => {
      const { filename, encoding, mimetype } = utils.createMockFileMeta();
      const file = truncatedFile(size);
      await expect(service.createOne({ file, filename, encoding, mimetype })).rejects.toEqual(
        new PayloadTooLargeException(),
      );
      expect(stored()).toEqual([]);
      expect(s3.openUploads.size).toBe(0);
    },
  );

  it('should be return unsupported media type exception', async () => {
    const { filename, encoding } = utils.createMockFileMeta();
    const file = new stream.Readable();
    const data = { file, filename, encoding, mimetype: 'broken' };
    await expect(service.createOne(data)).rejects.toEqual(new UnsupportedMediaTypeException());
    expect(stored()).toEqual([]);
  });
});

describe('StorageService', () => {
  let driver: StorageDriver;
  let service: StorageService;

  beforeEach(async () => {
    driver = await createStorageDriver(configService, DEFAULT_STORAGE_LIMITS);
    service = await createService(driver);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should stop reading the file when it cannot be stored', async () => {
    const service = await createService({
      write: () => Promise.reject(new Error('disk full')),
    } as Partial<StorageDriver> as StorageDriver);
    const data = utils.createMockFileMeta();

    await expect(service.createOne(data as any)).rejects.toThrow('disk full');

    await vi.waitFor(() => expect(data.file.destroyed).toBe(true));
  });

  describe('selectOne', () => {
    const size = async (image: Buffer) => {
      const { format, width, height } = await sharp(image).metadata();
      return { format, width, height };
    };
    const image = async () => {
      const buffer = await sharp({
        create: { width: 40, height: 30, channels: 3, background: 'red' },
      })
        .jpeg()
        .toBuffer();
      return utils.createMockFile({ mimetype: 'image/jpeg', buffer });
    };

    it('should be return file', async () => {
      const { filename, mimetype, buffer } = utils.createMockFile();
      const res = utils.createRepMock(mimetype);
      await service.selectOne(res, { filename, mimetype });
      expect(res.body.equals(buffer)).toBe(true);
    });

    it('should be return resize by width file', async () => {
      const { filename, mimetype } = await image();
      const res = utils.createRepMock(mimetype);
      await service.selectOne(res, { filename, mimetype }, { width: 20 });
      expect(await size(res.body)).toEqual({ format: 'jpeg', width: 20, height: 15 });
    });

    it('should be return resize by height file', async () => {
      const { filename, mimetype } = await image();
      const res = utils.createRepMock(mimetype);
      await service.selectOne(res, { filename, mimetype }, { height: 15 });
      expect(await size(res.body)).toEqual({ format: 'jpeg', width: 20, height: 15 });
    });

    it('should never enlarge', async () => {
      const { filename, mimetype } = await image();
      const res = utils.createRepMock(mimetype);
      await service.selectOne(res, { filename, mimetype }, { width: 400 });
      expect(await size(res.body)).toEqual({ format: 'jpeg', width: 40, height: 30 });
    });

    it('should leave the response alone when the file is not an image', async () => {
      const { filename, mimetype } = utils.createMockFile();
      const res = utils.createRepMock('never set');
      await expect(service.selectOne(res, { filename, mimetype }, { width: 1 })).rejects.toThrow(
        'unsupported image format',
      );
      expect(res.destroyed).toBe(false);
    });

    it('should fail when the file breaks off while it is resized', async () => {
      const source = new stream.Readable({
        read() {
          this.destroy();
        },
      });
      const service = await createService({ ...driver, read: async () => source });
      await expect(
        service.selectOne(utils.createRepMock(), { filename: 'a', mimetype: 'a' }, { width: 1 }),
      ).rejects.toMatchObject({ code: 'ERR_STREAM_PREMATURE_CLOSE' });
    });

    // An open file that is only garbage collected ends the process.
    it.each([{}, { width: 1 }])(
      'should close the file when the client left before it was opened: %j',
      async (resize) => {
        const file = await image();
        const read = vi.fn((key: string) => driver.read(key));
        const service = await createService({ ...driver, read });
        const server = createServer().listen(0, '127.0.0.1');
        await once(server, 'listening');
        const client = get({ port: (server.address() as AddressInfo).port });
        client.on('error', () => undefined);
        const [, response] = await once(server, 'request');
        client.destroy();
        await once(response, 'close');
        server.close();

        await service.selectOne(Object.assign(response, { type: () => response }), file, resize);

        const stream = await read.mock.results[0].value;
        await vi.waitFor(() => expect(stream.closed).toBe(true));
      },
    );

    it('should be return not found exception', async () => {
      const error = new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);
      await expect(
        service.selectOne(utils.createRepMock(), { filename: 'broken', mimetype: 'broken' }),
      ).rejects.toEqual(error);
    });
  });

  describe('deleteOne', () => {
    it('should be delete file', async () => {
      const { filePath, filename } = utils.createMockFile();
      await service.deleteOne(filename);
      expect(fs.existsSync(filePath)).toEqual(false);
    });

    it('should be return not found exception', async () => {
      const error = new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);
      await expect(service.deleteOne('broken')).rejects.toEqual(error);
    });
  });
});
