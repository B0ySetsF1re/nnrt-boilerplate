import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parse } from 'dotenv';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfigService } from '../config/index.js';

import { dataSourceOptions } from './options.js';

const options = (env: Record<string, string> = {}): any => {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  return dataSourceOptions(new ConfigService());
};

describe('dataSourceOptions', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('should never let TypeORM drop, sync or migrate by itself', () => {
    const env = {
      TYPEORM_DROP_SCHEMA: 'true',
      TYPEORM_SYNCHRONIZE: 'true',
      TYPEORM_MIGRATIONS_RUN: 'true',
    };
    expect(options(env)).toMatchObject({
      dropSchema: false,
      synchronize: false,
      migrationsRun: false,
    });
  });

  it('should read the connection from the environment', () => {
    expect(options({ TYPEORM_HOST: 'db.internal', TYPEORM_PORT: '6000' })).toMatchObject({
      type: 'postgres',
      host: 'db.internal',
      port: 6000,
    });
  });

  it('should not change text that looks like a number', () => {
    const env = {
      TYPEORM_HOST: '10',
      TYPEORM_DATABASE: '2026',
      TYPEORM_USERNAME: '1e5',
      TYPEORM_PASSWORD: '12345678901234567890',
    };
    expect(options(env)).toMatchObject({
      host: '10',
      database: '2026',
      username: '1e5',
      password: '12345678901234567890',
    });
  });

  it('should not list the sample admin as a project migration', () => {
    expect(JSON.stringify(options().migrations)).not.toContain('sample-admin');
  });

  it('should connect without SSL unless it is turned on', () => {
    expect(options({ TYPEORM_SSL: 'false' }).ssl).toBe(false);
    expect(options({ TYPEORM_SSL: '' }).ssl).toBe(false);
  });

  it('should verify the server against the CA file with SSL on', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nftbp-'));
    const ca = join(dir, 'ca.pem');
    writeFileSync(ca, 'the certificate');

    expect(options({ TYPEORM_SSL: 'true', TYPEORM_SSL_CA: ca }).ssl).toEqual({
      ca: 'the certificate',
      rejectUnauthorized: true,
    });
    rmSync(dir, { recursive: true });
  });

  it('should refuse SSL without a CA file', () => {
    expect(() => options({ TYPEORM_SSL: 'true', TYPEORM_SSL_CA: '' })).toThrow(/TYPEORM_SSL_CA/);
  });

  it('should refuse a value that is neither true nor false', () => {
    expect(() => options({ TYPEORM_SSL: 'TRUE' })).toThrow(/TYPEORM_SSL must be true or false/);
  });
});

// A local start empties the database it reaches, so that must never be another project's.
describe('local settings', () => {
  const root = join(import.meta.dirname, '../../../..');
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  const compose = read('docker-compose.yaml');

  it('should publish Postgres on 127.0.0.1 only, which fails when the port is taken', () => {
    expect(compose).toContain("- '127.0.0.1:${POSTGRES_PORT:-5432}:5432'");
  });

  it.each(['development', 'test', 'example'])(
    'should name that address and a database of this project in .env.%s',
    (name) => {
      const env = parse(read(`apps/api/.env.${name}`));
      expect(env.TYPEORM_HOST).toBe('127.0.0.1');
      expect(env.TYPEORM_DATABASE).not.toBe('postgres');
      expect(compose).toContain(`POSTGRES_DB: ${env.TYPEORM_DATABASE}\n`);
    },
  );
});
