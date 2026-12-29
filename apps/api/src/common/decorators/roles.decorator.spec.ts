import { Test, type TestingModule } from '@nestjs/testing';
import { ApiOperation } from '@nestjs/swagger';
import { Controller } from '@nestjs/common';
import { UserRoleEnum } from '@repo/contracts';
import { describe, expect, it } from 'vitest';

import { UseRole } from './roles.decorator.js';

describe('UseRole', () => {
  const decorator = UseRole(UserRoleEnum.USER);

  it('should be defined', () => {
    expect(decorator).toBeDefined();
  });

  it('should be return custom summary into swagger/apiOperation metadata', async () => {
    @Controller()
    class TestController {
      @UseRole(UserRoleEnum.USER)
      public foo(): void {}
    }

    const module: TestingModule = await Test.createTestingModule({
      controllers: [TestController],
    }).compile();

    const [operation, roles, security] = ['swagger/apiOperation', 'roles', 'swagger/apiSecurity'];
    const received = module.get<TestController>(TestController).foo;

    expect(Reflect.getMetadataKeys(received)).toEqual([operation, roles, security]);
    expect(Reflect.getMetadata(roles, received)).toEqual([UserRoleEnum.USER]);
    expect(Reflect.getMetadata(operation, received)).toEqual({
      summary: '[ROLE: USER]',
    });
  });

  it('should be return modify summary into swagger/apiOperation metadata', async () => {
    @Controller()
    class TestController {
      @UseRole(UserRoleEnum.USER)
      @ApiOperation({ summary: 'Test' })
      public foo(): void {}
    }

    const module: TestingModule = await Test.createTestingModule({
      controllers: [TestController],
    }).compile();

    const [operation, roles, security] = ['swagger/apiOperation', 'roles', 'swagger/apiSecurity'];
    const received = module.get<TestController>(TestController).foo;

    expect(Reflect.getMetadataKeys(received)).toEqual([operation, roles, security]);
    expect(Reflect.getMetadata(roles, received)).toEqual([UserRoleEnum.USER]);
    expect(Reflect.getMetadata(operation, received)).toEqual({
      summary: '[ROLE: USER]: Test',
    });
  });

  it('should be return merge options into swagger/apiOperation metadata', async () => {
    @Controller()
    class TestController {
      @UseRole(UserRoleEnum.USER)
      @ApiOperation({ deprecated: true })
      public foo(): void {}
    }

    const module: TestingModule = await Test.createTestingModule({
      controllers: [TestController],
    }).compile();

    const [operation, roles, security] = ['swagger/apiOperation', 'roles', 'swagger/apiSecurity'];
    const received = module.get<TestController>(TestController).foo;

    expect(Reflect.getMetadataKeys(received)).toEqual([operation, roles, security]);
    expect(Reflect.getMetadata(roles, received)).toEqual([UserRoleEnum.USER]);
    expect(Reflect.getMetadata(operation, received)).toEqual({
      summary: '[ROLE: USER]',
      deprecated: true,
    });
  });
});
