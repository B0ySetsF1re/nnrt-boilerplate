import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';
import {
  Injectable,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { ErrorTypeEnum, type UserRoleEnum } from '@repo/contracts';

import type { UserEntity } from '../../users/entities/index.js';

/**
 * [description]
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  /**
   * [description]
   * @param reflector
   */
  constructor(private readonly reflector: Reflector) {
    super();
  }

  /**
   * [description]
   * @param err
   * @param user
   * @param info
   * @param ctx
   */
  public handleRequest(
    err: Error,
    user: UserEntity,
    info: Error,
    ctx: ExecutionContext,
  ): UserEntity | any {
    // Not the client's fault: the token may be fine, but its user couldn't be read.
    if (err instanceof ServiceUnavailableException) throw err;
    if (info) throw new UnauthorizedException(ErrorTypeEnum.AUTH_INVALID_TOKEN);
    if (!user) throw new UnauthorizedException(ErrorTypeEnum.AUTH_UNAUTHORIZED);

    const roles = this.reflector.get<UserRoleEnum[]>('roles', ctx.getHandler());
    if (!roles || (roles && roles.includes(user.role))) return user;
    throw new ForbiddenException(ErrorTypeEnum.AUTH_FORBIDDEN);
  }
}
