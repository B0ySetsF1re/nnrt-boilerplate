import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ErrorTypeEnum } from '@repo/contracts';
import bcrypt from 'bcrypt';
import type { FindOptionsWhere } from 'typeorm';

import { ConfigService } from '../../config/index.js';

import type { UserEntity } from '../users/entities/index.js';
import { UsersService } from '../users/index.js';

import type { CredentialsDto, JwtResponseDto, CreateProfileDto } from './dto/index.js';

/**
 * [description]
 */
@Injectable()
export class AuthService {
  /**
   * [description]
   * @private
   */
  private expiresIn = this.configService.get<number>('PASSPORT_EXPIRES');

  /**
   * [description]
   * @param configService
   * @param usersService
   * @param jwtService
   */
  constructor(
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  /**
   * [description]
   * @param id
   * @param ppid
   * @param role
   */
  public generateToken({ id, ppid, role }: UserEntity): JwtResponseDto {
    const token = this.jwtService.sign({ id, ppid });
    return { expiresIn: this.expiresIn, token, role };
  }

  /**
   * [description]
   * @param email
   * @param password
   */
  public async createToken({ email, password }: CredentialsDto): Promise<JwtResponseDto> {
    const user = await this.validateUser({ email });
    if (bcrypt.compareSync(password, user.password)) return this.generateToken(user);
    throw new UnauthorizedException(ErrorTypeEnum.AUTH_INCORRECT_CREDENTIALS);
  }

  /**
   * [description]
   * @param data
   */
  public async createUser(data: CreateProfileDto): Promise<JwtResponseDto> {
    const user = await this.usersService.createOne(data);
    return this.generateToken(user);
  }

  /**
   * [description]
   * @param data
   */
  public async validateUser(data: Partial<UserEntity>): Promise<UserEntity> {
    return this.usersService
      .selectOne(
        data as FindOptionsWhere<UserEntity>,
        { loadEagerRelations: false, select: ['id', 'ppid', 'role', 'password'] },
        // The only read that needs the password hash.
        { withHidden: true },
      )
      .catch(() => {
        throw new UnauthorizedException(ErrorTypeEnum.AUTH_INCORRECT_CREDENTIALS);
      });
  }
}
