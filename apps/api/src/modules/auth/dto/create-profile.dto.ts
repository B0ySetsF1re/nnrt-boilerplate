import { ApiProperty, PickType } from '@nestjs/swagger';
import { UserRoleEnum } from '@repo/contracts';
import { IsEnum } from 'class-validator';

import { CreateUserDto } from '../../users/index.js';

/**
 * [description]
 */
export enum CreateProfileRole {
  USER = UserRoleEnum.USER,
}

/**
 * [description]
 */
export class CreateProfileDto extends PickType(CreateUserDto, [
  'firstName',
  'lastName',
  'password',
  'email',
]) {
  /**
   * [description]
   */
  @IsEnum(CreateProfileRole)
  @ApiProperty({ enum: CreateProfileRole, examples: CreateProfileRole })
  public readonly role: UserRoleEnum;
}
