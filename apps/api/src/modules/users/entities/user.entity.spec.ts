import { randomUUID } from 'node:crypto';

import { UserRoleEnum } from '@repo/contracts';
import { compareSync } from 'bcrypt';
import { instanceToPlain, plainToInstance } from 'class-transformer';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ConfigService } from '../../../config/index.js';
import { dataSourceOptions } from '../../../database/options.js';
import { prepareDatabase } from '../../../database/startup.js';
import { FileEntity } from '../../files/entities/index.js';

import { UserEntity } from './user.entity.js';

const NEW_USER = { firstName: 'Ann', lastName: 'Lee', password: 'password1' };

describe('UserEntity', () => {
  it('should never put the password hash or ppid in a response', () => {
    const user = Object.assign(new UserEntity(), { ...NEW_USER, ppid: 'ppid' });
    expect(instanceToPlain(user)).toEqual({ firstName: 'Ann', lastName: 'Lee' });
  });

  it('should still read the password from a request', () => {
    expect(plainToInstance(UserEntity, NEW_USER).password).toBe('password1');
  });
});

describe('UserEntity in the database', () => {
  let ds: DataSource;

  const createUser = () =>
    ds
      .getRepository(UserEntity)
      .create({ ...NEW_USER, email: `${randomUUID()}@e.mail`, role: UserRoleEnum.USER })
      .save();
  const file = { fileSize: '1', mimetype: 'image/png', encoding: '7bit', extname: '.png' };

  beforeAll(async () => {
    ds = await prepareDatabase(new DataSource(dataSourceOptions(new ConfigService())), {
      drop: true,
      sync: true,
      migrate: false,
      sampleAdmin: false,
    });
  });

  afterAll(() => ds.destroy());

  it('should hash the password, and leave it out of normal reads', async () => {
    const { id, password, ppid } = await createUser();
    expect(compareSync('password1', password)).toBe(true);
    expect(ppid).toMatch(/^.{43}=$/);

    const user = await ds.getRepository(UserEntity).findOneByOrFail({ id });
    expect(user.password).toBeUndefined();
  });

  it('should change updatedAt, not createdAt, on update', async () => {
    const { id, createdAt, updatedAt } = await createUser();
    await ds.getRepository(UserEntity).save({ id, firstName: 'Eve' });

    const user = await ds.getRepository(UserEntity).findOneByOrFail({ id });
    expect(user.firstName).toBe('Eve');
    expect(user.createdAt).toEqual(createdAt);
    expect(user.updatedAt.getTime()).toBeGreaterThan(updatedAt.getTime());
  });

  // A kept oddity: cover has no column of its own, it is joined through the file's owner.
  it("should show a user's file as the cover without setting it", async () => {
    const owner = await createUser();
    const { id } = await ds
      .getRepository(FileEntity)
      .save({ ...file, title: 'a.png', filename: 'a', owner: { id: owner.id } });

    const user = await ds.getRepository(UserEntity).findOneByOrFail({ id: owner.id });
    expect(user.cover).toMatchObject({ id, title: 'a.png' });
    expect(instanceToPlain(user).cover).toBe(`${process.env.CDN}/${id}`);
  });

  it('should delete the files with their owner', async () => {
    const owner = await createUser();
    await ds
      .getRepository(FileEntity)
      .save({ ...file, title: 'b.png', filename: 'b', owner: { id: owner.id } });

    await ds.getRepository(UserEntity).delete(owner.id);
    expect(await ds.getRepository(FileEntity).countBy({ title: 'b.png' })).toBe(0);
  });
});
