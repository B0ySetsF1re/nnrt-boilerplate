import { Min, Max, IsArray, IsString, IsNotEmpty, IsOptional } from 'class-validator';
import { Expose, Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import type { FindManyOptions } from 'typeorm';

import { FindOneOptionsDto } from '../find-one-options/index.js';

/**
 * [description]
 */
export class FindManyOptionsDto<Entity>
  extends FindOneOptionsDto<Entity>
  implements Omit<FindManyOptions, 'select'>
{
  /**
   * Order, in which entities should be ordered
   */
  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @Transform(({ value }) => [].concat(value))
  @ApiProperty({
    type: [String],
    example: ['id'],
    description: 'Order, in which entities should be ordered.',
  })
  public readonly asc?: string[];

  /**
   * By default: ID
   * If the same fields are specified for sorting in two directions, the priority is given to DESC
   */
  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @Transform(({ value }) => [].concat(value))
  @ApiProperty({
    type: [String],
    example: ['id'],
    default: ['id'],
    description:
      'If the same fields are specified for sorting in two directions, the priority is given to DESC',
  })
  public readonly desc?: [keyof Entity];

  /**
   * Getter to form an object of order. Available after calling classToPlain
   *
   * Kept from the old API: without `asc` the unique id comes first, so `desc` alone changes nothing
   */
  @Expose({ toPlainOnly: true })
  public get order(): Record<string, 'ASC' | 'DESC'> {
    return Object.assign(
      {},
      ...(this.asc?.map((key) => ({ [key]: 'ASC' })) || [{ id: 'DESC' }]),
      ...(this.desc?.map((key) => ({ [key]: 'DESC' })) || []),
    );
  }

  /**
   * Offset (paginated) where from entities should be taken
   */
  @IsOptional()
  @Min(1)
  @ApiProperty({
    type: String,
    example: 1,
    description: 'Offset (paginated) where from entities should be taken',
  })
  public readonly page?: number = 1;

  /**
   * Limit (paginated) - max number of entities should be taken
   */
  @IsOptional()
  @Min(1)
  @Max(100)
  @ApiProperty({
    type: String,
    example: 5,
    default: 50,
    description: 'Limit (paginated) - max number of entities should be taken',
  })
  public readonly take?: number = 50;

  /**
   * Getter to form an object of skip. Available after calling classToPlain
   */
  @Expose({ toPlainOnly: true })
  public get skip(): number {
    return this.take * (this.page - 1);
  }
}
