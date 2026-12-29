import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable } from '@nestjs/common';

import { ConfigService } from '../../../config/index.js';

import type { UserEntity } from '../../users/entities/index.js';

import { AuthService } from '../auth.service.js';

/**
 * [description]
 */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  /**
   * [description]
   * @param configService
   * @param authService
   */
  constructor(
    private readonly configService: ConfigService,
    private readonly authService: AuthService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: configService.getString('PASSPORT_SECRET'),
    });
  }

  /**
   * [description]
   * @param id
   * @param ppid
   */
  public async validate({ id, ppid }: UserEntity): Promise<UserEntity> {
    return this.authService.validateUser({ id, ppid });
  }
}
