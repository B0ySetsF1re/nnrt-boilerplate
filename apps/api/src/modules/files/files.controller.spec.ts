import { Test, type TestingModule } from '@nestjs/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { createRepMock } from '../../../test/utils/index.js';
import { StorageService } from '../../multipart/index.js';

import type { UserEntity } from '../users/entities/index.js';

import { FileEntity } from './entities/index.js';
import {
  type CreateFileDto,
  DownloadFileDto,
  PaginationFilesDto,
  SelectFileDto,
  SelectFilesDto,
} from './dto/index.js';

import { FilesController } from './files.controller.js';
import { FilesService } from './files.service.js';

describe('FilesController', () => {
  let controller: FilesController;

  const downloadOne = vi.fn(async () => undefined);
  const optionsOne = new SelectFileDto();
  const optionsAll = new SelectFilesDto();
  const downloadFile = new DownloadFileDto();
  const expected = { file: null } as CreateFileDto;

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FilesController],
      providers: [
        {
          provide: StorageService,
          useValue: {},
        },
        {
          provide: FilesService,
          useValue: {
            createOne: () => new FileEntity(),
            selectAll: () => new PaginationFilesDto([[new FileEntity()], 1]),
            selectOne: () => new FileEntity(),
            deleteOne: () => new FileEntity(),
            downloadOne,
          },
        },
      ],
    }).compile();

    controller = module.get<FilesController>(FilesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('createOne', () => {
    it('should be return file entity', async () => {
      const received = await controller.createOne({} as UserEntity, expected);
      expect(received).toBeInstanceOf(FileEntity);
    });
  });

  describe('selectAll', () => {
    it('should be return files entity', async () => {
      const received = await controller.selectAll({} as UserEntity, optionsAll);
      expect(received).toBeInstanceOf(PaginationFilesDto);
    });
  });

  describe('selectOne', () => {
    it('should be return file entity', async () => {
      const received = await controller.selectOne({} as UserEntity, { id: '' }, optionsOne);
      expect(received).toBeInstanceOf(FileEntity);
    });
  });

  describe('deleteOne', () => {
    it('should be return file entity', async () => {
      const received = await controller.deleteOne({} as UserEntity, { id: '' });
      expect(received).toBeInstanceOf(FileEntity);
    });
  });

  describe('downloadOne', () => {
    it('should send the file and return nothing', async () => {
      const rep = createRepMock();
      const received = await controller.downloadOne(
        rep,
        {} as UserEntity,
        { id: '' },
        downloadFile,
      );
      expect(downloadOne).toHaveBeenCalledExactlyOnceWith(rep, { id: '' }, downloadFile);
      expect(received).toBeUndefined();
    });
  });
});
