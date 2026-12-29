import { ConflictException, Logger, UnauthorizedException } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { JwtModule } from '@nestjs/jwt';
import { ErrorTypeEnum, UserRoleEnum } from '@repo/contracts';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { ConfigModule, ConfigService } from '../../config/index.js';
import { DatabaseModule } from '../../database/index.js';

import type { UserEntity } from '../users/entities/index.js';
import { UsersModule, UsersService } from '../users/index.js';

import { AuthService } from './auth.service.js';
import type { CreateProfileDto } from './dto/index.js';

describe('AuthService', () => {
  const PASSPORT_EXPIRES = 0;
  const expected = {
    id: '067f2f3e-b936-4029-93d6-b2f58ae4f489',
    ppid: '9QAOQ595b3UKpRcscrYJMcCZp9AFNiGJjDtTHaHV47Q=',
    role: UserRoleEnum.ADMIN,
    firstName: 'John',
    lastName: 'Doe',
    email: 'example@e.mail',
  } as UserEntity;

  let service: AuthService;
  let users: UsersService;

  afterEach(() => vi.restoreAllMocks());

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [
        JwtModule.register({
          secret: 'some-secret',
        }),
        DatabaseModule,
        ConfigModule,
        UsersModule,
      ],
      providers: [
        AuthService,
        {
          provide: ConfigService,
          useValue: {
            get: () => PASSPORT_EXPIRES,
          },
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    users = module.get<UsersService>(UsersService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('generateToken', () => {
    const received = service.generateToken(expected);
    expect(received.expiresIn).toEqual(PASSPORT_EXPIRES);
    expect(received.role).toEqual(expected.role);
  });

  describe('createToken', () => {
    it('should be return jwt entity', async () => {
      const received = await service.createToken({ ...expected, password: 'password' });
      expect(received.expiresIn).toEqual(PASSPORT_EXPIRES);
      expect(received.role).toEqual(expected.role);
    });

    it('should be return unauthorized exception', async () => {
      const error = new UnauthorizedException(ErrorTypeEnum.AUTH_INCORRECT_CREDENTIALS);
      return service.createToken({ ...expected, password: '' }).catch((err) => {
        expect(err).toBeInstanceOf(UnauthorizedException);
        expect(err).toEqual(error);
      });
    });
  });

  describe('createUser', () => {
    const data = {
      role: UserRoleEnum.USER,
      firstName: 'firstName',
      lastName: 'lastName',
      email: 'email',
      password: 'password',
    } as CreateProfileDto;

    it('should be return jwt entity', async () => {
      const received = await service.createUser(data);
      expect(received.expiresIn).toEqual(PASSPORT_EXPIRES);
      expect(received.role).toEqual(data.role);
    });

    it('should be return conflict exception', async () => {
      const error = new ConflictException(ErrorTypeEnum.USER_ALREADY_EXIST);
      return service.createUser({ ...data, email: expected.email }).catch((err) => {
        expect(err).toBeInstanceOf(ConflictException);
        expect(err).toEqual(error);
      });
    });
  });

  describe('validateUser', () => {
    it('should log a failure that UsersService has not logged, and answer as before', async () => {
      const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      vi.spyOn(users, 'selectOne').mockRejectedValue(new TypeError('x is undefined'));

      await expect(service.validateUser(expected)).rejects.toEqual(
        new UnauthorizedException(ErrorTypeEnum.AUTH_INCORRECT_CREDENTIALS),
      );
      expect(log).toHaveBeenCalledExactlyOnceWith('TypeError: x is undefined');
    });

    it('should be return user entity', async () => {
      const received = await service.validateUser(expected);
      expect(received.id).toEqual(expected.id);
    });

    it('should be return unauthorized exception', async () => {
      const error = new UnauthorizedException(ErrorTypeEnum.AUTH_INCORRECT_CREDENTIALS);
      return service.validateUser({ ...expected, password: '' }).catch((err) => {
        expect(err).toBeInstanceOf(UnauthorizedException);
        expect(err).toEqual(error);
      });
    });
  });
});
