import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  Get,
  Post,
  Body,
  Query,
  Patch,
  Delete,
  UseGuards,
  Controller,
  UseInterceptors,
  ClassSerializerInterceptor,
} from '@nestjs/common';

import { User } from '../../common/decorators/index.js';

import { UserEntity } from '../users/entities/index.js';
import { UsersService } from '../users/index.js';

import { JwtAuthGuard } from './guards/index.js';
import {
  JwtResponseDto,
  CredentialsDto,
  CreateProfileDto,
  SelectProfileDto,
  UpdateProfileDto,
} from './dto/index.js';

import { AuthService } from './auth.service.js';

/**
 * [description]
 */
@ApiTags('auth')
@Controller('auth')
@UseInterceptors(ClassSerializerInterceptor)
export class AuthController {
  /**
   * [description]
   * @param usersService
   * @param authService
   */
  constructor(
    private readonly usersService: UsersService,
    private readonly authService: AuthService,
  ) {}

  /**
   * [description]
   * @param data
   */
  @Post('signin')
  public async createToken(@Body() data: CredentialsDto): Promise<JwtResponseDto> {
    return this.authService.createToken(data);
  }

  /**
   * [description]
   * @param data
   */
  @Post('signup')
  public async createUser(@Body() data: CreateProfileDto): Promise<JwtResponseDto> {
    return this.authService.createUser(data);
  }

  /**
   * [description]
   * @param id
   * @param options
   */
  @Get('profile')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  public async selectUser(
    @User() { id }: UserEntity,
    @Query() options: SelectProfileDto,
  ): Promise<UserEntity> {
    return this.usersService.selectOne({ id }, options);
  }

  /**
   * [description]
   * @param user
   * @param data
   */
  @Patch('profile')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  public async updateUser(
    @User() user: UserEntity,
    @Body() data: UpdateProfileDto,
  ): Promise<UserEntity> {
    return this.usersService.updateOne(user, data);
  }

  /**
   * [description]
   * @param id
   */
  @Delete('profile')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  public async deleteUser(@User() { id }: UserEntity): Promise<UserEntity> {
    return this.usersService.deleteOne({ id });
  }
}
