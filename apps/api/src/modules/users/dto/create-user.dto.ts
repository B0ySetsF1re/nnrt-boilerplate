import { IsEnum, IsEmail, MaxLength, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { UserRoleEnum } from '@repo/contracts';

/**
 * [description]
 */
export class CreateUserDto {
  /**
   * [description]
   */
  // SWC records the enum object as the type, and class-transformer fails when it calls that for an
  // object or an array. tsc recorded String. @Type isn't enough: arrays use the recorded type.
  @Reflect.metadata('design:type', String)
  @IsEnum(UserRoleEnum)
  @ApiProperty({ enum: UserRoleEnum, examples: UserRoleEnum })
  public readonly role: UserRoleEnum;

  /**
   * [description]
   */
  @MinLength(1)
  @MaxLength(32)
  @ApiProperty({ example: 'John' })
  public readonly firstName: string;

  /**
   * [description]
   */
  @MinLength(1)
  @MaxLength(32)
  @ApiProperty({ example: 'Doe' })
  public readonly lastName: string;

  /**
   * [description]
   */
  @IsEmail()
  @ApiProperty({ example: 'example@e.mail', maxLength: 320 })
  public readonly email: string;

  /**
   * [description]
   */
  @MinLength(8)
  @MaxLength(64)
  @ApiProperty({ minLength: 8, maxLength: 64, example: 'password' })
  public readonly password: string;
}
