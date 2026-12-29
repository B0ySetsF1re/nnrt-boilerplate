import {
  Logger,
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import type { NodeResponse } from '@nestjs/platform-node';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorTypeEnum } from '@repo/contracts';
import { instanceToPlain } from 'class-transformer';
import {
  Repository,
  type Brackets,
  type SaveOptions,
  type RemoveOptions,
  type FindOptionsWhere,
  type SelectQueryBuilder,
} from 'typeorm';

import type { FindManyOptionsDto } from '../../common/dto/index.js';
import { databaseFailure } from '../../common/errors/index.js';
import { type QueryOptions, applyQueryOptions } from '../../common/query/apply-query-options.js';
import { StorageService } from '../../multipart/index.js';

import type { UserEntity } from '../users/entities/index.js';

import { PaginationFilesDto, type DownloadFileDto } from './dto/index.js';
import { FileEntity } from './entities/index.js';

/**
 * [description]
 */
@Injectable()
export class FilesService {
  /**
   * [description]
   */
  private readonly logger = new Logger(FilesService.name);

  /**
   * [description]
   * @param fileEntityRepository
   * @param storageService
   */
  constructor(
    @InjectRepository(FileEntity)
    private readonly fileEntityRepository: Repository<FileEntity>,
    private readonly storageService: StorageService,
  ) {}

  /**
   * Saves the row of a file that is already stored. When that fails, the stored file is removed
   * @param owner
   * @param entityLike
   * @param options
   */
  public async createOne(
    { id, role }: Pick<UserEntity, 'id' | 'role'>,
    entityLike: Partial<FileEntity>,
    options?: SaveOptions,
  ): Promise<FileEntity> {
    // The answer contains the owner, so nothing else of the user may get in here.
    const owner = { id, role };
    const entity = this.fileEntityRepository.create({ ...entityLike, owner });
    return this.fileEntityRepository.save(entity, options).catch(async (error) => {
      const answer = databaseFailure(
        this.logger,
        error,
        new ConflictException(ErrorTypeEnum.FILE_ALREADY_EXIST),
      );
      await this.removeStored(entityLike.filename);
      throw answer;
    });
  }

  /**
   *  [description]
   * @param options
   */
  public find(options?: QueryOptions): SelectQueryBuilder<FileEntity> {
    const { metadata } = this.fileEntityRepository;
    return applyQueryOptions(
      this.fileEntityRepository.createQueryBuilder(metadata.name),
      // Reads the getters of the query DTOs, such as `skip`.
      instanceToPlain(options),
    );
  }

  /**
   * [description]
   * @param options the DTO itself, since a copy of it would lose its getters
   * @param owner   only lists the files of this user
   */
  public async selectAll(
    options?: FindManyOptionsDto<FileEntity> & { where?: Brackets },
    owner?: Pick<UserEntity, 'id'>,
  ): Promise<PaginationFilesDto> {
    // Checked first, since the getters can't cope with every name.
    const order = this.orderOf(options);
    const query: QueryOptions = { ...instanceToPlain(options), order };
    // Whole pages: with `take` and `skip` rounded separately, files would be repeated or left out.
    if (options?.take) {
      query.take = Math.round(options.take);
      query.skip = query.take * (options.page - 1);
    }
    const qb = this.find(query);
    if (options?.where) qb.andWhere(options.where);
    if (owner) qb.andWhere({ owner: { id: owner.id } });
    try {
      // Not getManyAndCount, which takes the total from a page that isn't full. A row without
      // anything to return, as with `select=owner`, isn't on the page but does count.
      const result = await qb.getMany();
      return new PaginationFilesDto([result, await qb.getCount()]);
    } catch (error) {
      throw databaseFailure(
        this.logger,
        error,
        new NotFoundException(ErrorTypeEnum.FILES_NOT_FOUND),
      );
    }
  }

  /**
   * [description]
   * @param conditions
   * @param options
   */
  public async selectOne(
    conditions: FindOptionsWhere<FileEntity>,
    options: QueryOptions = { loadEagerRelations: false },
  ): Promise<FileEntity> {
    return this.find(options)
      .where(conditions)
      .getOneOrFail()
      .catch((error) => {
        throw databaseFailure(
          this.logger,
          error,
          new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND),
        );
      });
  }

  /**
   * Removes the row first: a stored file without a row is only wasted space, while a row without
   * its file would be listed but not download
   * @param owner
   * @param conditions
   * @param options
   */
  public async deleteOne(
    owner: Pick<UserEntity, 'id'>,
    conditions: FindOptionsWhere<FileEntity>,
    options?: RemoveOptions,
  ): Promise<FileEntity> {
    const entity = await this.selectOne({ ...conditions, owner: { id: owner.id } });
    const removed = await this.fileEntityRepository.remove(entity, options).catch((error) => {
      throw databaseFailure(
        this.logger,
        error,
        new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND),
      );
    });
    await this.removeStored(entity.filename);
    return removed;
  }

  /**
   * [description]
   * @param rep
   * @param conditions
   * @param options
   */
  public async downloadOne(
    rep: NodeResponse,
    conditions: FindOptionsWhere<FileEntity>,
    options: DownloadFileDto,
  ): Promise<void> {
    const file = await this.selectOne(conditions);
    await this.storageService.selectOne(rep, file, options);
  }

  /**
   * The order a client asked for, or else the upload order. Unlike the `order` of the DTO, `desc`
   * works without `asc`.
   *
   * Every order ends with the unique id, or files that are equal could change places between pages
   * @param options
   */
  private orderOf(options?: FindManyOptionsDto<FileEntity>): QueryOptions['order'] {
    const { metadata } = this.fileEntityRepository;
    const asc: string[] = options?.asc ?? [];
    const desc: string[] = options?.desc ?? [];
    const unknown = Object.entries({ asc, desc })
      .filter(([, names]) => names.some((name) => !metadata.findColumnWithPropertyPath(name)))
      .map(([direction]) => `each value in ${direction} must be a column of a file`);
    if (unknown.length) throw new BadRequestException(unknown);
    if (!asc.length && !desc.length) return { createdAt: 'ASC', id: 'ASC' };

    const order = Object.fromEntries([
      ...asc.map((name) => [name, 'ASC'] as const),
      ...desc.map((name) => [name, 'DESC'] as const),
    ]);
    return { ...order, id: order.id ?? 'DESC' };
  }

  /**
   * Never fails: what the request did is decided already, and the file is only left over
   * @param filename
   */
  private async removeStored(filename: string): Promise<void> {
    try {
      await this.storageService.deleteOne(filename);
    } catch (error) {
      this.logger.error(`Could not remove ${filename}: ${error}`);
    }
  }
}
