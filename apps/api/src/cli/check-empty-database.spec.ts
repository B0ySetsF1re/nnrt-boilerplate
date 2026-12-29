import { randomUUID } from 'node:crypto';

import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { runStatements } from '../../test/setup/database.js';
import { ConfigService } from '../config/index.js';
import { dataSourceOptions } from '../database/options.js';

import { main } from './check-empty-database.js';

describe('check-empty-database', () => {
  const name = `nftbp_empty_${randomUUID().replaceAll('-', '')}`;
  let client: Client;

  /** Everything in the database that isn't part of Postgres. */
  const contents = async () => {
    const { rows } = await client.query(
      `SELECT relname AS name FROM pg_class WHERE relnamespace::regnamespace::text !~ '^(pg_|information_schema)'
       UNION ALL SELECT extname FROM pg_extension ORDER BY name`,
    );
    return rows.map((row) => row.name);
  };

  beforeAll(async () => {
    await runStatements([`CREATE DATABASE ${name}`]);
    const { host, port, username } = dataSourceOptions(new ConfigService()) as any;
    const password = new ConfigService().getString('TYPEORM_PASSWORD');
    client = new Client({ host, port, user: username, password, database: name });
    await client.connect();
  });

  beforeEach(() => {
    vi.stubEnv('TYPEORM_DATABASE', name);
    vi.spyOn(console, 'error').mockReturnValue();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  });

  afterAll(async () => {
    await client.end();
    await runStatements([`DROP DATABASE ${name}`]);
  });

  it('should accept an empty database and leave it as it is', async () => {
    const before = await contents();
    expect(await main()).toBe(0);
    expect(console.error).not.toHaveBeenCalled();
    expect(await contents()).toEqual(before);
  });

  // Some Postgres images and services come with extensions.
  it('should accept an extension with everything it brings', async () => {
    await client.query('CREATE EXTENSION pg_stat_statements; CREATE EXTENSION citext');
    expect(await main()).toBe(0);
  });

  it.each([
    // Without the index, which says less.
    ['a table', 'CREATE TABLE things (a int PRIMARY KEY)', 'things'],
    ['a view', 'CREATE VIEW seen AS SELECT 1', 'seen'],
    ['a sequence', 'CREATE SEQUENCE numbers', 'numbers'],
    ['a type', "CREATE TYPE mood AS ENUM ('ok')", 'mood'],
    ['a function', "CREATE FUNCTION one() RETURNS int LANGUAGE sql AS 'SELECT 1'", 'one'],
  ])('should refuse a database with %s and name it', async (_, statement, found) => {
    await client.query(statement);
    const before = await contents();

    expect(await main()).toBe(1);

    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(new RegExp(` it has: ${found}$`)),
    );
    expect(await contents()).toEqual(before);
  });

  it('should refuse a database with a schema of its own', async () => {
    await client.query('CREATE SCHEMA other');
    try {
      expect(await main()).toBe(1);
      expect(console.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('other'));
    } finally {
      await client.query('DROP SCHEMA other');
    }
  });

  it.each([
    ['TYPEORM_PORT', '1'],
    ['TYPEORM_DATABASE', 'nftbp_missing'],
  ])('should fail when it cannot connect: %s=%s', async (key, value) => {
    vi.stubEnv(key, value);
    expect(await main()).toBe(1);
    expect(console.error).toHaveBeenCalledOnce();
  });
});
