import { ApiHideProperty, ApiProperty } from '@nestjs/swagger';
import { Exclude, Transform } from 'class-transformer';
import {
  Column,
  Entity,
  OneToOne,
  OneToMany,
  BaseEntity,
  BeforeInsert,
  BeforeUpdate,
  CreateDateColumn,
  UpdateDateColumn,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';

import { UserRoleEnum } from '@repo/contracts';
import * as crypto from 'crypto';
import bcrypt from 'bcrypt';

import { FileEntity } from '../../files/entities/index.js';

/**
 * [description]
 */
@Entity('users')
export class UserEntity extends BaseEntity {
  /**
   * [description]
   */
  @ApiProperty({ readOnly: true })
  @PrimaryGeneratedColumn('uuid')
  public readonly id: string;

  /**
   * [description]
   */
  @Exclude()
  @ApiHideProperty()
  @Column({ type: 'varchar', length: 64 })
  public ppid: string;

  /**
   * [description]
   */
  @ApiProperty({ enum: UserRoleEnum, default: UserRoleEnum.USER })
  @Column({ type: 'enum', enum: UserRoleEnum, default: UserRoleEnum.USER })
  public readonly role: UserRoleEnum;

  /**
   * [description]
   */
  @ApiProperty({ maxLength: 32 })
  @Column({ type: 'varchar', length: 32 })
  public readonly firstName: string;

  /**
   * [description]
   */
  @ApiProperty({ maxLength: 32 })
  @Column({ type: 'varchar', length: 32 })
  public readonly lastName: string;

  /**
   * [description]
   */
  @ApiProperty({ maxLength: 320, uniqueItems: true })
  @Column({ type: 'varchar', length: 320, unique: true })
  public readonly email: string;

  /**
   * [description]
   */
  @Exclude({ toPlainOnly: true })
  @ApiHideProperty()
  @Column({ type: 'varchar', length: 64, select: false })
  public password: string;

  /**
   * [description]
   */
  @BeforeInsert()
  @BeforeUpdate()
  public hashPassword(): Promise<void> {
    if (!this.password) return;
    this.password = bcrypt.hashSync(this.password, 8);
    this.ppid = crypto
      .createHash('sha256')
      .update(this.password)
      .update(this.role)
      .digest('base64');
  }

  /**
   * [description]
   */
  @ApiProperty({ type: String, example: 'URL' })
  @Transform(({ value }) => value && value.src)
  @OneToOne(() => FileEntity, ({ owner }) => owner, {
    nullable: true,
    cascade: true,
    eager: true,
  })
  public readonly cover?: Relation<Partial<FileEntity>>;

  /**
   * [description]
   */
  @ApiHideProperty()
  @OneToMany(() => FileEntity, ({ owner }) => owner, {
    nullable: true,
    cascade: true,
    eager: false,
  })
  public readonly files?: Relation<Partial<FileEntity>[]>;

  /**
   * [description]
   */
  @ApiProperty({ readOnly: true })
  @CreateDateColumn({
    update: false,
    type: 'timestamptz',
    default: () => 'NOW()',
  })
  public readonly createdAt: Date;

  /**
   * [description]
   */
  @ApiProperty({ readOnly: true })
  @UpdateDateColumn({
    update: false,
    type: 'timestamptz',
    default: () => 'NOW()',
  })
  public readonly updatedAt: Date;
}
