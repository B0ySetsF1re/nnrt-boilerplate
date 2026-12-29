import { classToClassFromExist } from 'class-transformer';
import { Test, type TestingModule } from '@nestjs/testing';
import { beforeAll, describe, expect, it } from 'vitest';

import { ID } from '../../common/dto/index.js';

import { UserEntity } from './entities/index.js';
import {
  PaginationUsersDto,
  SelectUsersDto,
  SelectUserDto,
  CreateUserDto,
  UpdateUserDto,
} from './dto/index.js';

import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

describe('UsersController', () => {
  const optionsAll = new SelectUsersDto();
  const optionsOne = new SelectUserDto();
  const createOne = new CreateUserDto();
  const updateDto = new UpdateUserDto();
  const owner = new UserEntity();

  let controller: UsersController;

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        {
          provide: UsersService,
          useValue: {
            createOne: (data: Partial<UserEntity>) => classToClassFromExist(data, owner),
            selectAll: () => new PaginationUsersDto([[owner], 1]),
            selectOne: () => new UserEntity(),
            updateOne: (owner: UserEntity, data: Partial<UserEntity>) =>
              classToClassFromExist(data, owner),
            deleteOne: () => new UserEntity(),
          },
        },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('createOne', () => {
    it('should be return user entity', async () => {
      const received = await controller.createOne(createOne);
      expect(received).toBeInstanceOf(UserEntity);
    });
  });

  describe('selectAll', () => {
    it('should be return user entity', async () => {
      const received = await controller.selectAll(optionsAll);
      expect(received).toBeInstanceOf(PaginationUsersDto);
    });
  });

  describe('selectOne', () => {
    it('should be return user entity', async () => {
      const received = await controller.selectOne(owner, optionsOne);
      expect(received).toBeInstanceOf(UserEntity);
    });
  });

  describe('updateOne', () => {
    it('should be return user entity', async () => {
      const entityLike = classToClassFromExist({ cover: { id: '' } }, updateDto);
      const received = await controller.updateOne(owner, entityLike);
      expect(entityLike.cover).toBeInstanceOf(ID);
      expect(received).toBeInstanceOf(UserEntity);
    });
  });

  describe('deleteOne', () => {
    it('should be return user entity', async () => {
      const received = await controller.deleteOne(owner);
      expect(received).toBeInstanceOf(UserEntity);
    });
  });
});
