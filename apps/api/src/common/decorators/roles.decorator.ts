import { ApiBearerAuth, ApiOperation, DECORATORS } from '@nestjs/swagger';
import type { ApiOperationOptions } from '@nestjs/swagger';
import { SetMetadata } from '@nestjs/common';
import type { UserRoleEnum } from '@repo/contracts';

/**
 * [description]
 * @param roles
 * @constructor
 */
export const UseRole =
  (...roles: UserRoleEnum[]) =>
  /**
   *
   * @param target      [description]
   * @param key         [description]
   * @param descriptor  [description]
   */
  (
    target: Record<string, any>,
    key?: string | symbol,
    descriptor?: TypedPropertyDescriptor<any>,
  ): void => {
    const operation: ApiOperationOptions = Reflect.getMetadata(
      DECORATORS.API_OPERATION,
      descriptor.value,
    );

    if (!operation) ApiOperation({ summary: `[ROLE: ${roles}]` })(target, key, descriptor);
    else operation.summary = `[ROLE: ${roles}]${operation.summary && ': ' + operation.summary}`;

    SetMetadata('roles', roles)(target, key, descriptor);
    ApiBearerAuth()(target, key, descriptor);
  };
