import { ApiTags, ApiQuery, ApiBearerAuth } from '@nestjs/swagger';
import {
  Res,
  Get,
  Post,
  Body,
  Param,
  Query,
  Delete,
  UseGuards,
  Controller,
  UseInterceptors,
  ClassSerializerInterceptor,
} from '@nestjs/common';
import type { NodeResponse } from '@nestjs/platform-node';

import { ID, FindManyOptionsDto, FindOneOptionsDto } from '../../common/dto/index.js';
import { UseMultipartInterceptor } from '../../multipart/index.js';
import { User } from '../../common/decorators/index.js';

import { JwtAuthGuard } from '../auth/guards/index.js';
import { UserEntity } from '../users/entities/index.js';

import { PaginationFilesDto, CreateFileDto, DownloadFileDto } from './dto/index.js';
import { FileEntity } from './entities/index.js';

import { FilesService } from './files.service.js';

/**
 * [description]
 */
@ApiTags('files')
@Controller('files')
@UseInterceptors(ClassSerializerInterceptor)
export class FilesController {
  /**
   * [description]
   * @param filesService
   */
  constructor(private readonly filesService: FilesService) {}

  /**
   * [description]
   * @param owner
   * @param file
   */
  @Post()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @UseMultipartInterceptor()
  public async createOne(
    @User() owner: UserEntity,
    @Body() { file }: CreateFileDto,
  ): Promise<FileEntity> {
    return this.filesService.createOne(owner, file);
  }

  /**
   * [description]
   * @param owner
   * @param options
   */
  @Get()
  @ApiBearerAuth()
  // The DTO describes the sorting of /users, which differs.
  @ApiQuery({
    name: 'asc',
    required: false,
    description:
      'Columns to sort by, lowest first. Without asc and desc, files are in upload order. An unknown column is refused',
  })
  @ApiQuery({
    name: 'desc',
    required: false,
    description:
      'Columns to sort by, highest first. They come after the columns in asc, and win if a column is in both',
    default: [],
  })
  @UseGuards(JwtAuthGuard)
  public async selectAll(
    @User() owner: UserEntity,
    @Query() options: FindManyOptionsDto<FileEntity>,
  ): Promise<PaginationFilesDto> {
    return this.filesService.selectAll(options, owner);
  }

  /**
   * [description]
   * @param owner
   * @param conditions
   * @param options
   */
  @Get(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  public async selectOne(
    @User() owner: UserEntity,
    @Param() conditions: ID,
    @Query() options: FindOneOptionsDto<FileEntity>,
  ): Promise<FileEntity> {
    return this.filesService.selectOne({ ...conditions, owner: { id: owner.id } }, options);
  }

  /**
   * [description]
   * @param owner
   * @param conditions
   */
  @Delete(':id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  public async deleteOne(@User() owner: UserEntity, @Param() conditions: ID): Promise<FileEntity> {
    return this.filesService.deleteOne(owner, conditions);
  }

  /**
   * [description]
   * @param rep
   * @param owner
   * @param conditions
   * @param options
   */
  @Get('download/:id')
  public async downloadOne(
    @Res() rep: NodeResponse,
    @User() owner: UserEntity,
    @Param() conditions: ID,
    @Query() options: DownloadFileDto,
  ): Promise<void> {
    await this.filesService.downloadOne(rep, conditions, options);
  }
}
