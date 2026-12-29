import { DataSource, EntityPropertyNotFoundError, type SelectQueryBuilder } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ConfigService } from '../../config/index.js';
import { dataSourceOptions } from '../../database/options.js';
import { FileEntity } from '../../modules/files/entities/index.js';
import { UserEntity } from '../../modules/users/entities/index.js';

import { applyQueryOptions } from './apply-query-options.js';

const INJECTION = 'id"; DROP TABLE users; --';

describe('applyQueryOptions', () => {
  let ds: DataSource;

  const users = () => ds.getRepository(UserEntity).createQueryBuilder('UserEntity');
  const files = () => ds.getRepository(FileEntity).createQueryBuilder('FileEntity');
  /** The selected columns of the main entity, as they are named in the database. */
  const selected = (qb: SelectQueryBuilder<any>) =>
    [...qb.getSql().matchAll(new RegExp(`"${qb.alias}"\\."(\\w+)" AS`, 'g'))].map(
      ([, name]) => name,
    );
  const orderBy = (qb: SelectQueryBuilder<any>) => qb.getSql().split(' ORDER BY ')[1];

  beforeAll(async () => {
    ds = await new DataSource(dataSourceOptions(new ConfigService())).initialize();
  });

  afterAll(() => ds.destroy());

  it('should select every column but the hidden ones by default', () => {
    const qb = applyQueryOptions(users());
    expect(selected(qb)).toEqual(expect.arrayContaining(['id', 'ppid', 'email', 'updatedAt']));
    expect(selected(qb)).not.toContain('password');
  });

  describe('select', () => {
    it('should select only the given columns', () => {
      expect(selected(applyQueryOptions(users(), { select: ['id', 'email'] }))).toEqual([
        'id',
        'email',
      ]);
    });

    it('should select a column once, however often it is asked for', () => {
      expect(selected(applyQueryOptions(users(), { select: ['id', 'id'] }))).toEqual(['id']);
    });

    it('should drop hidden columns', () => {
      const qb = applyQueryOptions(users(), { select: ['id', 'password'] });
      expect(selected(qb)).toEqual(['id']);
    });

    it('should use the defaults when only hidden columns were asked for', () => {
      const options = { select: ['password'] };
      expect(applyQueryOptions(users(), options).getSql()).toBe(
        applyQueryOptions(users()).getSql(),
      );
    });

    it('should keep hidden columns with withHidden', () => {
      const qb = applyQueryOptions(users(), { select: ['id', 'password'] }, { withHidden: true });
      expect(selected(qb)).toEqual(['id', 'password']);
    });
  });

  describe('order', () => {
    it('should sort by the given columns, in the given order', () => {
      const qb = applyQueryOptions(users(), { order: { role: 'ASC', firstName: 'DESC' } });
      expect(orderBy(qb)).toMatch(/role" ASC, .*firstName" DESC$/);
    });

    // Sorting by the hash would tell a caller something about it.
    it('should drop hidden columns', () => {
      const order = { password: 'ASC', email: 'ASC' } as const;
      expect(orderBy(applyQueryOptions(users(), { order }))).toMatch(/^\S*email" ASC$/);
      expect(orderBy(applyQueryOptions(users(), { order: { password: 'ASC' } }))).toBeUndefined();
    });

    it('should keep hidden columns with withHidden', () => {
      const qb = applyQueryOptions(users(), { order: { password: 'ASC' } }, { withHidden: true });
      expect(orderBy(qb)).toMatch(/password" ASC$/);
    });

    it('should sort by a column that is not selected', () => {
      const qb = applyQueryOptions(files(), {
        select: ['title'],
        order: { createdAt: 'DESC' },
        skip: 1,
        take: 1,
      });
      expect(selected(qb)).toEqual(['title']);
      expect(orderBy(qb)).toMatch(/createdAt" DESC/);
    });
  });

  // Uncaught, this is the 500 that the API has always answered for an unknown column.
  describe('unknown columns', () => {
    it.each(['nope', INJECTION, 'UserEntity.id', '__proto__', ''])('should refuse %j', (name) => {
      for (const options of [{ select: [name] }, { select: ['id', name, 'password'] }]) {
        const qb = users();
        expect(() => applyQueryOptions(qb, options)).toThrow(EntityPropertyNotFoundError);
        expect(qb.getSql()).not.toContain('DROP');
      }

      const qb = users();
      const order = Object.fromEntries(['email', name].map((key) => [key, 'ASC' as const]));
      expect(() => applyQueryOptions(qb, { order })).toThrow(EntityPropertyNotFoundError);
      expect(qb.getSql()).not.toContain('DROP');
    });

    it('should refuse to sort by a relation without a column of its own', () => {
      expect(() => applyQueryOptions(users(), { order: { cover: 'ASC' } })).toThrow(
        EntityPropertyNotFoundError,
      );
    });
  });

  describe('eager relations', () => {
    it.each([undefined, true])('should join them when loadEagerRelations is %s', (value) => {
      const sql = applyQueryOptions(users(), { loadEagerRelations: value }).getSql();
      expect(sql).toMatch(/LEFT JOIN "files" .*"ownerId"/);
      expect(sql).toMatch(/cover"\."title" AS/);
    });

    it('should not join them when loadEagerRelations is false', () => {
      expect(applyQueryOptions(users(), { loadEagerRelations: false }).getSql()).not.toMatch(
        /JOIN/,
      );
    });

    it('should not select them next to an explicit select', () => {
      expect(applyQueryOptions(users(), { select: ['id'] }).getSql()).not.toMatch(/title/);
    });
  });

  it('should page', () => {
    const { skip, take } = applyQueryOptions(users(), { skip: 20, take: 10 }).expressionMap;
    expect({ skip, take }).toEqual({ skip: 20, take: 10 });
  });

  it('should round a page like Postgres does, so that the total is right', () => {
    const { skip, take } = applyQueryOptions(users(), { skip: 0.75, take: 2.5 }).expressionMap;
    expect({ skip, take }).toEqual({ skip: 1, take: 3 });
  });

  it.each([
    [1000, true, 1000],
    [0, undefined, undefined],
    [null, undefined, undefined],
  ])('should turn a cache time of %s into caching: %s', (value, cache, cacheDuration) => {
    const map = applyQueryOptions(users(), { cache: value }).expressionMap;
    expect(map.cache).toBe(cache);
    expect(map.cacheDuration).toBe(cacheDuration);
  });
});
