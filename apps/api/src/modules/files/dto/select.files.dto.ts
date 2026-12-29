import { IsOptional, MaxLength, MinLength } from 'class-validator';
import { Brackets } from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';

import { FindManyOptionsDto } from '../../../common/dto/index.js';

import type { FileEntity } from '../entities/index.js';

/**
 * [description]
 */
export class SelectFilesDto extends FindManyOptionsDto<FileEntity> {
  /**
   * [description]
   */
  @IsOptional()
  @MinLength(1)
  @MaxLength(256)
  @ApiProperty({ example: 'example.md' })
  public readonly title?: string;

  /**
   * [description]
   */
  public get where(): Brackets {
    const { title } = this;
    return new Brackets((qb) => {
      if (title) qb.andWhere('"FileEntity"."title" ilike(:title)', { title: `%${title}%` });
    });
  }
}
