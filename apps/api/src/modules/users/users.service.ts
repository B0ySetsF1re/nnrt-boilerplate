import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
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

import { databaseFailure } from '../../common/errors/index.js';
import { type QueryOptions, applyQueryOptions } from '../../common/query/apply-query-options.js';

import { FileEntity } from '../files/entities/index.js';

import { PaginationUsersDto } from './dto/index.js';
import { UserEntity } from './entities/index.js';

/**
 * [description]
 */
@Injectable()
export class UsersService {
  /**
   * [description]
   */
  private readonly logger = new Logger(UsersService.name);

  /**
   * [description]
   * @param userEntityRepository
   */
  constructor(
    @InjectRepository(UserEntity)
    public readonly userEntityRepository: Repository<UserEntity>,
  ) {}

  /**
   * [description]
   * @param entityLike
   * @param options
   */
  public async createOne(
    entityLike: Partial<UserEntity>,
    options?: SaveOptions,
  ): Promise<UserEntity> {
    const entity = this.userEntityRepository.create(entityLike);
    const { id } = await this.userEntityRepository.save(entity, options).catch((error) => {
      throw databaseFailure(
        this.logger,
        error,
        new ConflictException(ErrorTypeEnum.USER_ALREADY_EXIST),
      );
    });

    return this.selectOne({ id }, { loadEagerRelations: true });
  }

  /**
   * [description]
   * @param options
   * @param access
   */
  public find(
    options?: QueryOptions,
    access?: { withHidden?: boolean },
  ): SelectQueryBuilder<UserEntity> {
    const { metadata } = this.userEntityRepository;
    return applyQueryOptions(
      this.userEntityRepository.createQueryBuilder(metadata.name),
      // Reads the getters of the query DTOs, such as `order` and `skip`.
      instanceToPlain(options),
      access,
    );
  }

  /**
   * [description]
   * @param options
   */
  public async selectAll(
    options: QueryOptions & { where?: Brackets } = { loadEagerRelations: false },
  ): Promise<PaginationUsersDto> {
    const qb = this.find(options);
    if (options.where) qb.where(options.where);
    // Kept from the old API: a list with covers can only be sorted by a selected column. The sort
    // is by id unless asc is given, so `select` without id is refused too.
    if (options.loadEagerRelations !== false && this.sortsByUnselected(options)) {
      throw new NotFoundException(ErrorTypeEnum.USERS_NOT_FOUND);
    }
    return qb
      .getManyAndCount()
      .then((data) => new PaginationUsersDto(data))
      .catch((error) => {
        throw databaseFailure(
          this.logger,
          error,
          new NotFoundException(ErrorTypeEnum.USERS_NOT_FOUND),
        );
      });
  }

  /**
   * [description]
   * @param conditions
   * @param options
   * @param access withHidden also reads the password hash, if it is in `select`
   */
  public async selectOne(
    conditions: FindOptionsWhere<UserEntity>,
    options: QueryOptions = { loadEagerRelations: false },
    access?: { withHidden?: boolean },
  ): Promise<UserEntity> {
    return this.find(options, access)
      .where(conditions)
      .getOneOrFail()
      .catch((error) => {
        throw databaseFailure(
          this.logger,
          error,
          new NotFoundException(ErrorTypeEnum.USER_NOT_FOUND),
        );
      });
  }

  /**
   * [description]
   * @param conditions
   * @param entityLike
   * @param options
   */
  public async updateOne(
    conditions: Partial<UserEntity>,
    entityLike: Partial<UserEntity>,
    options?: SaveOptions,
  ): Promise<UserEntity> {
    const mergeIntoEntity = await this.selectOne({ id: conditions.id });
    // Saving a cover makes this user the file's owner, so it must be theirs already.
    if (entityLike.cover && !(await this.ownsFile(mergeIntoEntity.id, entityLike.cover.id))) {
      throw new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);
    }

    const entity = this.userEntityRepository.merge(mergeIntoEntity, entityLike);
    const { id } = await this.userEntityRepository.save(entity, options).catch((error) => {
      throw databaseFailure(
        this.logger,
        error,
        new ConflictException(ErrorTypeEnum.USER_ALREADY_EXIST),
      );
    });

    return this.selectOne({ id }, { loadEagerRelations: true });
  }

  /**
   * [description]
   * @param conditions
   * @param options
   */
  public async deleteOne(
    conditions: FindOptionsWhere<UserEntity>,
    options?: RemoveOptions,
  ): Promise<UserEntity> {
    const entity = await this.selectOne(conditions);
    return this.userEntityRepository.remove(entity, options).catch((error) => {
      throw databaseFailure(
        this.logger,
        error,
        new NotFoundException(ErrorTypeEnum.USER_NOT_FOUND),
      );
    });
  }

  /**
   * [description]
   * @param ownerId
   * @param id
   */
  private async ownsFile(ownerId: string, id?: string): Promise<boolean> {
    if (!id) return false;
    return this.userEntityRepository.manager
      .existsBy(FileEntity, { id, owner: { id: ownerId } })
      .catch((error) => {
        throw databaseFailure(this.logger, error, error);
      });
  }

  /**
   * [description]
   * @param options
   */
  private sortsByUnselected({ select, order }: QueryOptions): boolean {
    const visible = this.userEntityRepository.metadata.columns
      .filter(({ isSelect }) => isSelect)
      .map(({ propertyPath }) => propertyPath);
    const selected = select?.filter((name) => visible.includes(name));
    const names = selected?.length ? selected : visible;
    return Object.keys(order ?? {}).some((name) => !names.includes(name));
  }
}
