import { IsOptional, MaxLength, MinLength } from 'class-validator';
import { Brackets } from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';

import { FindManyOptionsDto } from '../../../common/dto/index.js';

import type { UserEntity } from '../entities/index.js';

/**
 * [description]
 */
export class SelectUsersDto extends FindManyOptionsDto<UserEntity> {
  /**
   * [description]
   */
  @IsOptional()
  @MinLength(1)
  @MaxLength(65)
  @ApiProperty({ example: 'John Doe' })
  public readonly fullName?: string;

  /**
   * [description]
   */
  public get where(): Brackets {
    const { fullName } = this;
    return new Brackets((qb) => {
      if (fullName)
        qb.andWhere(
          `concat("UserEntity"."firstName", ' ', "UserEntity"."lastName") ILIKE(:fullName)`,
          { fullName: `%${fullName}%` },
        );
    });
  }
}
