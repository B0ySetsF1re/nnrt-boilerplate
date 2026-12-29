import { TypeOrmModule } from '@nestjs/typeorm';
import { Module } from '@nestjs/common';

import { FileEntity } from './entities/index.js';

import { FilesController } from './files.controller.js';
import { FilesService } from './files.service.js';

/**
 * [description]
 */
@Module({
  imports: [TypeOrmModule.forFeature([FileEntity])],
  controllers: [FilesController],
  providers: [FilesService],
  exports: [FilesService],
})
export class FilesModule {}
