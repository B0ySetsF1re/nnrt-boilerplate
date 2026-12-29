import { Test, type TestingModule } from '@nestjs/testing';
import { beforeAll, describe, expect, it } from 'vitest';

import { UserEntity } from '../users/entities/index.js';
import { UsersService } from '../users/index.js';

import { JwtResponseDto, type SelectProfileDto } from './dto/index.js';

import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

describe('AuthController', () => {
  let controller: AuthController;
  const options = {} as SelectProfileDto;
  const expected = {} as UserEntity;

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: UsersService,
          useValue: {
            selectOne: () => new UserEntity(),
            updateOne: () => new UserEntity(),
            deleteOne: () => new UserEntity(),
          },
        },
        {
          provide: AuthService,
          useValue: {
            createToken: () => new JwtResponseDto(),
            createUser: () => new JwtResponseDto(),
          },
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('createToken', () => {
    it('should be return jwt entity', async () => {
      const received = await controller.createToken(expected);
      expect(received).toBeInstanceOf(JwtResponseDto);
    });
  });

  describe('createUser', () => {
    it('should be return jwt entity', async () => {
      const received = await controller.createUser(expected);
      expect(received).toBeInstanceOf(JwtResponseDto);
    });
  });

  describe('selectUser', () => {
    it('should be return user entity', async () => {
      const received = await controller.selectUser(expected, options);
      expect(received).toBeInstanceOf(UserEntity);
    });
  });

  describe('updateUser', () => {
    it('should be return user entity', async () => {
      const received = await controller.updateUser(expected, { firstName: '' });
      expect(received).toBeInstanceOf(UserEntity);
    });
  });

  describe('deleteUser', () => {
    it('should be return remove user entity', async () => {
      const received = await controller.deleteUser(expected);
      expect(received).toBeInstanceOf(UserEntity);
    });
  });
});
