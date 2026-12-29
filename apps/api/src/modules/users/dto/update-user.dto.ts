import { IsOptional, ValidateNested } from 'class-validator';
import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';

import { ID } from '../../../common/dto/index.js';

import { CreateUserDto } from './create-user.dto.js';

/**
 * [description]
 */
export class UpdateUserDto extends PartialType(CreateUserDto) {
  /**
   * [description]
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => ID)
  @ApiProperty({ type: ID })
  public readonly cover?: ID;
}
