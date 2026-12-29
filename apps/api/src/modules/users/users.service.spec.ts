import { randomUUID } from 'node:crypto';

import {
  ConflictException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { instanceToInstance, plainToClassFromExist, plainToInstance } from 'class-transformer';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ErrorTypeEnum, UserRoleEnum } from '@repo/contracts';
import { DataSource, EntityPropertyNotFoundError } from 'typeorm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { ConfigModule } from '../../config/index.js';
import { DatabaseModule } from '../../database/index.js';
import { FileEntity } from '../files/entities/index.js';

import { PaginationUsersDto, SelectUsersDto } from './dto/index.js';
import { UserEntity } from './entities/index.js';

import { UsersService } from './users.service.js';

describe('UsersService', () => {
  const expected = {
    id: 'd2727cf0-8631-48ea-98fd-29d7404b1bfd',
    role: UserRoleEnum.ADMIN,
    email: 'test@e.mail',
    password: 'password',
    firstName: 'John',
    lastName: 'Laurence',
    createdAt: new Date('2021-01-15T05:43:30.034Z'),
    updatedAt: new Date('2021-01-15T05:43:30.034Z'),
  } as UserEntity;

  let module: TestingModule;
  let service: UsersService;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [TypeOrmModule.forFeature([UserEntity]), ConfigModule, DatabaseModule],
      providers: [UsersService],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  afterAll(() => module.close());

  const newFile = (owner: UserEntity) =>
    module
      .get(DataSource)
      .getRepository(FileEntity)
      .save({
        title: 'a.png',
        filename: randomUUID(),
        fileSize: '1',
        mimetype: 'image/png',
        encoding: '7bit',
        extname: '.png',
        owner: { id: owner.id },
      });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('when the database fails', () => {
    afterEach(() => vi.restoreAllMocks());

    const outage = Object.assign(new Error('Connection terminated'), { code: 'ECONNRESET' });
    const broken = new TypeError('x is undefined');
    const unavailable = new ServiceUnavailableException(ErrorTypeEnum.SERVICE_UNAVAILABLE);
    const logged = async (work: () => Promise<unknown>, answer: Error): Promise<string[]> => {
      const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      try {
        await expect(work()).rejects.toEqual(answer);
        return log.mock.calls.flat();
      } finally {
        log.mockRestore();
      }
    };

    it('should log why a user cannot be saved, without the password hash', async () => {
      const save = vi.spyOn(service.userEntityRepository, 'save');
      const messages = await logged(
        () => service.createOne({ ...expected, id: undefined, lastName: null }),
        new ConflictException(ErrorTypeEnum.USER_ALREADY_EXIST),
      );
      const error: any = await (save.mock.results[0].value as Promise<unknown>).catch((e) => e);
      save.mockRestore();

      expect(error.parameters).toContainEqual(expect.stringMatching(/^\$2b\$/));
      expect(messages).toEqual([
        'QueryFailedError 23502: null value in column "lastName" of relation "users" violates not-null constraint',
      ]);
    });

    it.each([
      ['an outage, and answer 503', 'Error ECONNRESET: Connection terminated', outage],
      ['another failure, and answer as before', 'TypeError: x is undefined', broken],
    ])('should log in every method %s', async (_, message, error) => {
      const { userEntityRepository: repository } = service;
      const user = await service.createOne({ ...expected, id: undefined, email: 'out@e.mail' });
      const answer = (usual: Error) => (error === outage ? unavailable : usual);
      const notFound = answer(new NotFoundException(ErrorTypeEnum.USER_NOT_FOUND));
      const taken = answer(new ConflictException(ErrorTypeEnum.USER_ALREADY_EXIST));

      vi.spyOn(repository, 'save').mockRejectedValue(error);
      expect(await logged(() => service.createOne(expected), taken)).toEqual([message]);
      expect(await logged(() => service.updateOne(user, {}), taken)).toEqual([message]);
      vi.spyOn(repository.manager, 'existsBy').mockRejectedValue(error);
      const cover = { id: randomUUID() } as FileEntity;
      expect(await logged(() => service.updateOne(user, { cover }), answer(error))).toEqual([
        message,
      ]);
      vi.spyOn(repository, 'remove').mockRejectedValue(error);
      expect(await logged(() => service.deleteOne({ id: user.id }), notFound)).toEqual([message]);
      vi.spyOn(module.get(DataSource), 'createQueryRunner').mockImplementation(() => {
        throw error;
      });
      expect(await logged(() => service.selectOne({ id: user.id }), notFound)).toEqual([message]);
      expect(
        await logged(
          () => service.selectAll(),
          answer(new NotFoundException(ErrorTypeEnum.USERS_NOT_FOUND)),
        ),
      ).toEqual([message]);

      vi.restoreAllMocks();
      await service.deleteOne({ id: user.id });
    });

    it('should not log a missing user or a taken email', async () => {
      const id = randomUUID();
      const notFound = new NotFoundException(ErrorTypeEnum.USER_NOT_FOUND);
      expect(await logged(() => service.selectOne({ id }), notFound)).toEqual([]);

      const taken = new ConflictException(ErrorTypeEnum.USER_ALREADY_EXIST);
      const copy = { ...expected, id: undefined, email: 'example@e.mail' };
      expect(await logged(() => service.createOne(copy), taken)).toEqual([]);
    });
  });

  describe('createOne', () => {
    it('should be return user entity', async () => {
      const received = await service.createOne(expected);
      expect(received).toBeInstanceOf(UserEntity);
      expect(received).toEqual({
        ...expected,
        password: undefined,
        cover: null,
        ppid: expect.any(String),
      });
    });

    it('should be return conflict exception', async () => {
      const error = new ConflictException(ErrorTypeEnum.USER_ALREADY_EXIST);
      return service.createOne(expected).catch((err) => {
        expect(err).toBeInstanceOf(ConflictException);
        expect(err).toEqual(error);
      });
    });
  });

  describe('selectAll', () => {
    it('should be return users pagination entity', async () => {
      const received = await service.selectAll();
      expect(received).toBeInstanceOf(PaginationUsersDto);
      expect(received.total).toEqual(2);
    });

    it('should be return users pagination entity by full-name filtering', async () => {
      const options = plainToClassFromExist(new SelectUsersDto(), { fullName: 'Lau' });
      const received = await service.selectAll(options);
      expect(received).toBeInstanceOf(PaginationUsersDto);
      expect(received.total).toEqual(1);
    });

    it('should be return not found exception', async () => {
      const options = plainToClassFromExist(new SelectUsersDto(), { page: -1 });
      const error = new NotFoundException(ErrorTypeEnum.USERS_NOT_FOUND);
      return service.selectAll(options).catch((err) => {
        expect(err).toBeInstanceOf(NotFoundException);
        expect(err).toEqual(error);
      });
    });
  });

  describe('selectOne', () => {
    it('should be return user entity', async () => {
      const received = await service.selectOne({ id: expected.id });
      expect(received).toBeInstanceOf(UserEntity);
      expect(received.id).toEqual(expected.id);
    });

    it('should be return not found exception', async () => {
      const error = new NotFoundException(ErrorTypeEnum.USER_NOT_FOUND);
      return service.selectOne({ id: '' }).catch((err) => {
        expect(err).toBeInstanceOf(NotFoundException);
        expect(err).toEqual(error);
      });
    });
  });

  describe('updateOne', () => {
    it('should be return user entity', async () => {
      const received = await service.updateOne(expected, { password: 'some-secret' });
      expect(received).toBeInstanceOf(UserEntity);
      expect(received.password).not.toEqual(expected.password);
      expect(received.ppid).not.toEqual(expected.ppid);
      expect(received.id).toEqual(expected.id);
    });

    it('should be return user entity with cover', async () => {
      const { id } = await newFile(expected);
      const entityLike = { cover: { id } };
      const received = await service.updateOne(expected, entityLike);
      expect(instanceToInstance(received).cover).toEqual(expect.any(String));
      expect(instanceToInstance(received).hashPassword()).toBe(undefined);
      expect(received).toBeInstanceOf(UserEntity);
      expect(received.id).toEqual(expected.id);
    });

    it('should be return conflict exception', async () => {
      const error = new NotFoundException(ErrorTypeEnum.USER_NOT_FOUND);
      return service.updateOne({ id: expected.id }, {}).catch((err) => {
        expect(err).toBeInstanceOf(NotFoundException);
        expect(err).toEqual(error);
      });
    });

    it('should be return not found exception', async () => {
      const error = new ConflictException(ErrorTypeEnum.USER_ALREADY_EXIST);

      vi.spyOn(service, 'selectOne').mockImplementationOnce(async () => ({ id: '' }) as UserEntity);

      return service.updateOne({ id: '' }, { password: null }).catch((err) => {
        expect(err).toBeInstanceOf(ConflictException);
        expect(err).toEqual(error);
      });
    });
  });

  describe('deleteOne', () => {
    it('should be return user entity', async () => {
      const received = await service.deleteOne({ id: expected.id });
      expect(received).toBeInstanceOf(UserEntity);
      expect(received.id).toEqual(undefined);
    });

    it('should be return not found exception', async () => {
      const error = new NotFoundException(ErrorTypeEnum.USER_NOT_FOUND);

      vi.spyOn(service, 'selectOne').mockImplementationOnce(async () => new UserEntity());

      return service.deleteOne({ id: '' }).catch((err) => {
        expect(err).toBeInstanceOf(NotFoundException);
        expect(err).toEqual(error);
      });
    });
  });

  const newUser = (data: Partial<UserEntity> = {}) =>
    service.createOne({
      role: UserRoleEnum.USER,
      email: `${randomUUID()}@e.mail`,
      password: 'password',
      firstName: 'Ann',
      lastName: 'Lee',
      ...data,
    });

  describe('password hash', () => {
    it('should not be read unless hidden columns are allowed', async () => {
      const { id } = await newUser();
      const options = { select: ['id', 'password'] };

      expect((await service.selectOne({ id }, options)).password).toBeUndefined();
      expect((await service.selectOne({ id }, options, { withHidden: true })).password).toMatch(
        /^\$2b\$08\$/,
      );
      for (const user of (await service.selectAll(options)).result) {
        expect(user.password).toBeUndefined();
      }
    });
  });

  // With a password and ppid in the conditions, matching too much would sign in the wrong user.
  it('should match nobody when a condition is undefined', async () => {
    const { id } = await newUser();
    await expect(service.selectOne({ id, ppid: undefined })).rejects.toThrow(
      ErrorTypeEnum.USER_NOT_FOUND,
    );
  });

  describe('sorting', () => {
    const list = (query: object) => service.selectAll(plainToInstance(SelectUsersDto, query));

    it.each([
      { select: ['firstName'] },
      { select: ['id'], asc: ['firstName'] },
      { select: ['id'], asc: ['id'], desc: ['email'] },
      { asc: ['password'] },
      { select: ['id', 'password'], asc: ['password'] },
    ])('should answer not found when the sort column is not selected: %j', async (query) => {
      await expect(list(query)).rejects.toEqual(
        new NotFoundException(ErrorTypeEnum.USERS_NOT_FOUND),
      );
    });

    it('should allow it without relations', async () => {
      const lastName = randomUUID().slice(0, 8);
      for (const firstName of ['Bea', 'Ada']) await newUser({ firstName, lastName });

      const query = { eager: 'false', fullName: lastName };
      const byName = await list({ ...query, select: ['id'], asc: ['firstName'] });
      const names = await list({ ...query, select: ['firstName'], asc: ['firstName'] });

      expect(names.result).toEqual([{ firstName: 'Ada' }, { firstName: 'Bea' }]);
      expect(byName.result).toHaveLength(2);
    });

    it.each([{ asc: ['nope'] }, { desc: ['nope'] }, { select: ['nope'] }])(
      'should fail on an unknown column, not answer not found: %j',
      async (query) => {
        await expect(list(query)).rejects.toThrow(EntityPropertyNotFoundError);
      },
    );
  });

  describe('cover', () => {
    const ownerOf = async (id: string) =>
      (
        await module
          .get(DataSource)
          .getRepository(FileEntity)
          .findOneOrFail({ where: { id }, relations: { owner: true } })
      ).owner.id;
    const notFound = new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);

    it("should refuse another user's file and leave its owner alone", async () => {
      const [owner, other] = [await newUser(), await newUser()];
      const { id } = await newFile(owner);

      await expect
        .soft(service.updateOne(other, { cover: { id }, firstName: 'Eve' }))
        .rejects.toEqual(notFound);

      expect.soft(await ownerOf(id)).toBe(owner.id);
      expect.soft((await service.selectOne({ id: other.id })).firstName).toBe('Ann');
    });

    it('should refuse a file that does not exist', async () => {
      const user = await newUser();
      for (const cover of [{ id: randomUUID() }, {}]) {
        await expect.soft(service.updateOne(user, { cover })).rejects.toEqual(notFound);
      }
    });

    it('should report a missing user before the file', async () => {
      await expect(
        service.updateOne({ id: randomUUID() }, { cover: { id: randomUUID() } }),
      ).rejects.toEqual(new NotFoundException(ErrorTypeEnum.USER_NOT_FOUND));
    });

    it('should accept the file of the user being updated', async () => {
      const user = await newUser();
      const { id } = await newFile(user);

      expect((await service.updateOne(user, { cover: { id } })).cover).toMatchObject({ id });
      expect(await ownerOf(id)).toBe(user.id);
    });

    it('should ignore null without a file', async () => {
      expect((await service.updateOne(await newUser(), { cover: null })).cover).toBeNull();
    });
  });

  // More at once than the connection pool holds.
  it('should not run out of connections when many users are written at once', async () => {
    const users = await Promise.all(Array.from({ length: 30 }, () => newUser()));
    await Promise.all(users.map((user) => service.updateOne(user, { firstName: 'Eve' })));
    await Promise.all(users.map(({ id }) => service.deleteOne({ id })));
  });
});
