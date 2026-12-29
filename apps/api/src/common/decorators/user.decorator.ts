import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

import type { UserEntity } from '../../modules/users/entities/index.js';

/**
 * [description]
 */
export const User = createParamDecorator((data: string, ctx: ExecutionContext): UserEntity => {
  const request = ctx.switchToHttp().getRequest();
  return data ? request.user && request.user[data] : request.user;
});
