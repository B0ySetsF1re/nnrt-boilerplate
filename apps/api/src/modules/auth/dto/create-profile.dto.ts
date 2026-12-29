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
  // SWC records the enum object as the type, and class-transformer fails when it calls that for an
  // object or an array. tsc recorded String. @Type isn't enough: arrays use the recorded type.
  @Reflect.metadata('design:type', String)
  @IsEnum(CreateProfileRole)
  @ApiProperty({ enum: CreateProfileRole, examples: CreateProfileRole })
  public readonly role: UserRoleEnum;
}
