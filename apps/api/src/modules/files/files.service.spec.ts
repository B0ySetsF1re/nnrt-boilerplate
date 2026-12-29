import { randomUUID } from 'node:crypto';

import { BadRequestException, ConflictException, Logger, NotFoundException } from '@nestjs/common';
import type { NodeResponse } from '@nestjs/platform-node';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import { ErrorTypeEnum, UserRoleEnum } from '@repo/contracts';
import { plainToClass, plainToClassFromExist, plainToInstance } from 'class-transformer';
import { DataSource, type Repository } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { FindManyOptionsDto } from '../../common/dto/index.js';
import { ConfigModule } from '../../config/index.js';
import { DatabaseModule } from '../../database/index.js';
import { StorageService } from '../../multipart/index.js';

import { UserEntity } from '../users/entities/index.js';

import { PaginationFilesDto, SelectFilesDto, SelectFileDto, DownloadFileDto } from './dto/index.js';
import { FileEntity } from './entities/index.js';

import { FilesService } from './files.service.js';

describe('FilesService', () => {
  const owner = plainToClass(UserEntity, { id: '067f2f3e-b936-4029-93d6-b2f58ae4f489' });
  const expected = {
    id: 'd2727cf0-8631-48ea-98fd-29d7404b1bfd',
    title: 'test',
    filename: 'eb8898d6-3927-4b17-9fea-7805eb8f5a1c',
    fileSize: '150',
    mimetype: 'image/jpg',
    encoding: '7bit',
    extname: '.jpg',
    createdAt: new Date('2021-01-15T05:43:30.034Z'),
    updatedAt: new Date('2021-01-15T05:43:30.034Z'),
  } as FileEntity;

  const storage = {
    selectOne: vi.fn(async () => undefined),
    deleteOne: vi.fn(async () => undefined),
  };

  let module: TestingModule;
  let service: FilesService;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [TypeOrmModule.forFeature([FileEntity]), DatabaseModule, ConfigModule],
      providers: [FilesService, { provide: StorageService, useValue: storage }],
    }).compile();

    service = module.get<FilesService>(FilesService);
  });

  afterAll(() => module.close());

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createOne', () => {
    it('should be return file entity', async () => {
      const received = await service.createOne(owner, { ...expected, owner });
      expect(received).toBeInstanceOf(FileEntity);
      expect(received.src).toEqual(`${process.env.CDN}/${expected.id}`);
      expect(received).toEqual({ ...expected, owner });
    });

    it('should be return conflict exception', async () => {
      const error = new ConflictException(ErrorTypeEnum.FILE_ALREADY_EXIST);
      return service.createOne(owner, { ...expected, fileSize: '0' }).catch((err) => {
        expect(err).toBeInstanceOf(ConflictException);
        expect(err).toStrictEqual(error);
      });
    });
  });

  describe('selectAll', () => {
    it('should be return files pagination entity', async () => {
      const received = await service.selectAll();
      expect(received).toBeInstanceOf(PaginationFilesDto);
      expect(received.total).toEqual(2);
    });

    it('should be return files pagination entity by title filtering', async () => {
      const options = plainToClassFromExist(new SelectFilesDto(), { title: '  ' });
      const received = await service.selectAll(options);
      expect(received).toBeInstanceOf(PaginationFilesDto);
      expect(received.total).toEqual(0);
    });

    it('should be return not found exception', async () => {
      const options = plainToClassFromExist(new SelectFilesDto(), { page: -1 });
      const error = new NotFoundException(ErrorTypeEnum.FILES_NOT_FOUND);
      return service.selectAll(options).catch((err) => {
        expect(err).toBeInstanceOf(NotFoundException);
        expect(err).toStrictEqual(error);
      });
    });
  });

  describe('selectOne', () => {
    const options = plainToClassFromExist(new SelectFileDto(), {});

    it('should be return file entity', async () => {
      const received = await service.selectOne({ id: expected.id }, options);
      expect(received).toBeInstanceOf(FileEntity);
      expect(received).toEqual(expected);
    });

    it('should be return not found exception', async () => {
      const error = new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);
      return service.selectOne({ id: '' }, options).catch((err) => {
        expect(err).toBeInstanceOf(NotFoundException);
        expect(err).toStrictEqual(error);
      });
    });
  });

  describe('deleteOne', () => {
    it('should be return file entity', async () => {
      const received = await service.deleteOne(owner, { id: expected.id });
      expect(received).toBeInstanceOf(FileEntity);
      expect(received.id).toBe(undefined);
    });

    it('should be return not found exception by owner', async () => {
      const error = new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);
      const owner = { id: '' } as UserEntity;

      vi.spyOn(service, 'selectOne').mockImplementationOnce(async () => new FileEntity());

      return service.deleteOne(owner, { id: expected.id }).catch((err) => {
        expect(err).toBeInstanceOf(NotFoundException);
        expect(err).toStrictEqual(error);
      });
    });

    it('should be return not found exception by id', async () => {
      const error = new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);

      vi.spyOn(service, 'selectOne').mockImplementationOnce(async () => new FileEntity());

      return service.deleteOne(owner, { id: '' }).catch((err) => {
        expect(err).toBeInstanceOf(NotFoundException);
        expect(err).toStrictEqual(error);
      });
    });
  });

  describe('downloadOne', () => {
    const options = plainToClassFromExist(new DownloadFileDto(), {});
    const rep = {} as NodeResponse;

    it('should send the file', async () => {
      const file = await service.createOne(owner, { ...expected, id: undefined });
      await service.downloadOne(rep, { id: file.id }, options);
      expect(storage.selectOne).toHaveBeenCalledExactlyOnceWith(
        rep,
        expect.objectContaining({ id: file.id, filename: expected.filename }),
        options,
      );
    });

    it('should be return not found exception', async () => {
      const error = new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);
      return service.downloadOne(rep, { id: '' }, options).catch((err) => {
        expect(err).toBeInstanceOf(NotFoundException);
        expect(err).toStrictEqual(error);
      });
    });
  });

  describe('with files of two users', () => {
    const files = (): Repository<FileEntity> => module.get(getRepositoryToken(FileEntity));
    const newOwner = (): Promise<UserEntity> => {
      const users = files().manager.getRepository(UserEntity);
      return users.save(
        users.create({
          firstName: 'Ann',
          lastName: 'Lee',
          email: `${randomUUID()}@e.mail`,
          password: 'password',
          role: UserRoleEnum.USER,
        }),
      );
    };
    const newFile = (user: UserEntity, data: Partial<FileEntity> = {}) =>
      service.createOne(user, {
        ...expected,
        id: undefined,
        createdAt: undefined,
        updatedAt: undefined,
        filename: randomUUID(),
        ...data,
      });
    const exists = (id: string) => files().existsBy({ id });

    let user: UserEntity;

    /** The files of `user` that a client gets for the given query parameters. */
    const list = (query: object) =>
      service.selectAll(
        plainToInstance(FindManyOptionsDto<FileEntity>, query, { enableImplicitConversion: true }),
        user,
      );
    const titles = async (query: object) => (await list(query)).result.map(({ title }) => title);

    beforeEach(async () => {
      const other = await newOwner();
      user = await newOwner();
      for (const title of ['c', 'a', 'b']) {
        await newFile(user, { title });
        await newFile(other, { title });
      }
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    describe('selectAll', () => {
      it('should page through the files of their owner in the given order', async () => {
        for (const [page, title] of ['a', 'b', 'c'].entries()) {
          const received = await list({ asc: 'title', take: '1', page: `${page + 1}` });
          expect(received).toMatchObject({ result: [{ title }], total: 3 });
        }
        expect(await list({ asc: 'title', take: '1', page: '4' })).toEqual({
          result: [],
          total: 3,
        });
      });

      it('should sort by desc without asc', async () => {
        expect(await titles({ desc: 'title' })).toEqual(['c', 'b', 'a']);
      });

      it('should sort by asc first, then by desc, and prefer desc for the same column', async () => {
        await newFile(user, { title: 'a', extname: '.png' });
        const { result } = await list({ asc: 'title', desc: 'extname' });
        expect(result.map(({ title, extname }) => title + extname)).toEqual([
          'a.png',
          'a.jpg',
          'b.jpg',
          'c.jpg',
        ]);
        expect(await titles({ asc: 'title', desc: 'title' })).toEqual(['c', 'b', 'a', 'a']);
      });

      // Without a last, unique column a file could be on two pages, and another one on none.
      it.each([{ asc: 'mimetype' }, { desc: ['encoding', 'mimetype'] }])(
        'should sort files that are equal by id, highest first: %j',
        async (query) => {
          for (let i = 0; i < 3; i++) await newFile(user);
          const ids: string[] = [];
          for (const page of ['1', '2', '3']) {
            ids.push(...(await list({ ...query, take: '2', page })).result.map(({ id }) => id));
          }
          expect(new Set(ids).size).toBe(6);
          expect(ids).toEqual([...ids].sort().reverse());
        },
      );

      it('should keep the upload order without sorting, also across pages', async () => {
        for (const title of ['f', 'd', 'e']) await newFile(user, { title });
        const uploaded = ['c', 'a', 'b', 'f', 'd', 'e'];

        expect(await titles({})).toEqual(uploaded);
        expect(await titles({ select: 'title' })).toEqual(uploaded);
        for (const [page, title] of uploaded.entries()) {
          expect(await list({ select: 'title', take: '1', page: `${page + 1}` })).toEqual({
            result: [{ title }],
            total: 6,
          });
        }
      });

      it('should sort files uploaded at the same moment by id', async () => {
        const createdAt = new Date('2021-01-15T05:43:30.034Z');
        for (let i = 0; i < 5; i++) await newFile(user, { createdAt });
        const ids: string[] = [];
        for (let page = 1; page <= 8; page++) {
          ids.push(...(await list({ take: '1', page: `${page}` })).result.map(({ id }) => id));
        }
        expect(new Set(ids).size).toBe(8);
        // Older than the three files that every test starts with.
        expect(ids.slice(0, 5)).toEqual(ids.slice(0, 5).sort());
      });

      it('should sort by id in the given direction', async () => {
        const ids = (await list({ asc: 'id' })).result.map(({ id }) => id);
        expect(ids).toEqual([...ids].sort());
      });

      it('should sort by a column that is not selected', async () => {
        expect(await list({ select: 'title', desc: 'createdAt' })).toEqual({
          result: [{ title: 'b' }, { title: 'a' }, { title: 'c' }],
          total: 3,
        });
      });

      it('should return files that look the same when their id is not selected', async () => {
        expect(await list({ select: 'mimetype' })).toEqual({
          result: Array(3).fill({ mimetype: 'image/jpg' }),
          total: 3,
        });
      });

      it.each([
        'nope',
        'constructor',
        '__proto__',
        'src',
        'owner.email',
        'id"; DROP TABLE files; --',
      ])('should refuse to sort by %s', async (name) => {
        for (const direction of ['asc', 'desc']) {
          await expect
            .soft(list({ [direction]: ['title', name] }))
            .rejects.toEqual(
              new BadRequestException([`each value in ${direction} must be a column of a file`]),
            );
        }
      });

      // The owner is never listed, which leaves nothing of the rows. They still count.
      it('should count the files when nothing that is selected can be returned', async () => {
        expect(await list({ select: 'owner' })).toEqual({ result: [], total: 3 });
      });

      it('should keep the filter of the options and the owner', async () => {
        const options = plainToClassFromExist(new SelectFilesDto(), { title: 'A' });
        expect(await service.selectAll(options, user)).toMatchObject({
          result: [{ title: 'a' }],
          total: 1,
        });
        expect((await service.selectAll(new SelectFilesDto(), user)).total).toBe(3);
      });

      it('should list nothing for an owner without an id', async () => {
        await expect(service.selectAll(undefined, { id: undefined })).rejects.toThrow();
      });

      it('should log an outage in both reads, and answer as before', async () => {
        const outage = Object.assign(new Error('Connection terminated'), { code: 'ECONNRESET' });
        vi.spyOn(module.get(DataSource), 'createQueryRunner').mockImplementation(() => {
          throw outage;
        });
        const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        await expect(service.selectAll()).rejects.toEqual(
          new NotFoundException(ErrorTypeEnum.FILES_NOT_FOUND),
        );
        await expect(service.selectOne({ id: randomUUID() })).rejects.toEqual(
          new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND),
        );
        const message = 'Error ECONNRESET: Connection terminated';
        expect(log.mock.calls).toEqual([[message], [message]]);
      });
    });

    describe('createOne', () => {
      it('should return only id and role of the owner', async () => {
        const { owner } = await newFile(user);
        expect({ ...owner }).toEqual({ id: user.id, role: UserRoleEnum.USER });
        expect(Object.keys(owner).sort()).toEqual(['id', 'role']);
      });

      it('should remove the stored file when the row cannot be saved', async () => {
        storage.deleteOne.mockClear();
        await expect(newFile(user, { filename: 'key', fileSize: '0' })).rejects.toEqual(
          new ConflictException(ErrorTypeEnum.FILE_ALREADY_EXIST),
        );
        expect(storage.deleteOne).toHaveBeenCalledExactlyOnceWith('key');
      });

      it('should log a stored file that cannot be removed and keep the original error', async () => {
        const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        storage.deleteOne.mockRejectedValueOnce(new Error('store is down'));
        await expect(newFile(user, { filename: 'key', fileSize: '0' })).rejects.toEqual(
          new ConflictException(ErrorTypeEnum.FILE_ALREADY_EXIST),
        );
        expect(log.mock.calls).toEqual([
          [expect.stringMatching(/^QueryFailedError 23514: .*violates check constraint/)],
          [expect.stringMatching(/key.*store is down/)],
        ]);
      });
    });

    describe('deleteOne', () => {
      it('should remove the row before the stored file', async () => {
        const { id, filename } = await newFile(user);
        let rowExists: boolean;
        storage.deleteOne.mockClear().mockImplementationOnce(async () => {
          rowExists = await exists(id);
        });
        await service.deleteOne(user, { id });
        expect(storage.deleteOne).toHaveBeenCalledExactlyOnceWith(filename);
        expect(rowExists).toBe(false);
      });

      it('should keep the stored file when the row cannot be removed', async () => {
        const { id } = await newFile(user);
        storage.deleteOne.mockClear();
        vi.spyOn(files(), 'remove').mockRejectedValueOnce(new Error('connection lost'));
        const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        await expect(service.deleteOne(user, { id })).rejects.toEqual(
          new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND),
        );
        expect(log).toHaveBeenCalledExactlyOnceWith('Error: connection lost');
        expect(storage.deleteOne).not.toHaveBeenCalled();
        expect(await exists(id)).toBe(true);
      });

      it('should log a stored file that cannot be removed, since the row is gone', async () => {
        const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        const { id, filename } = await newFile(user);
        storage.deleteOne.mockRejectedValueOnce(new Error('store is down'));
        expect(await service.deleteOne(user, { id })).toMatchObject({ filename });
        expect(await exists(id)).toBe(false);
        expect(log).toHaveBeenCalledExactlyOnceWith(
          expect.stringMatching(new RegExp(`${filename}.*store is down`)),
        );
      });

      it("should refuse another user's file", async () => {
        const { id } = await newFile(await newOwner());
        await expect(service.deleteOne(user, { id })).rejects.toEqual(
          new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND),
        );
        await expect(service.deleteOne({ id: undefined }, { id })).rejects.toThrow();
        expect(await exists(id)).toBe(true);
      });
    });

    // More at once than the connection pool holds.
    it('should not run out of connections when many files are written at once', async () => {
      const created = await Promise.all(Array.from({ length: 30 }, () => newFile(user)));
      await Promise.all(created.map(({ id }) => service.deleteOne(user, { id })));
      expect((await list({})).total).toBe(3);
    });
  });
});
