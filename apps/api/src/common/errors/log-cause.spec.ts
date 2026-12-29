import { Logger, NotFoundException } from '@nestjs/common';
import { DataSource, EntityNotFoundError } from 'typeorm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { ConfigService } from '../../config/index.js';
import { dataSourceOptions } from '../../database/options.js';

import { logCause } from './log-cause.js';

const HASH = '$2b$10$abcdefghijklmnopqrstuuJ8m1Zc5vY0u3n1yVb0Qm8e7tKq2W6xS';

describe('logCause', () => {
  const logger = new Logger('SomeService');
  const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
  let ds: DataSource;

  const failure = (query: string, parameters: unknown[]): Promise<unknown> =>
    ds.query(query, parameters).then(
      () => expect.unreachable('the query should fail'),
      (error) => error,
    );

  beforeAll(async () => {
    ds = await new DataSource(dataSourceOptions(new ConfigService())).initialize();
    await ds.query('CREATE TABLE secrets (hash varchar(80) UNIQUE, id uuid, needed int NOT NULL)');
  });
  afterEach(() => log.mockClear());
  afterAll(async () => {
    await ds.query('DROP TABLE secrets');
    await ds.destroy();
  });

  it('should log the message and the code, and nothing of the values', async () => {
    const error = await failure('INSERT INTO secrets (hash) VALUES ($1)', [HASH]);
    // What must stay out of the log.
    expect(error).toMatchObject({ parameters: [HASH], detail: expect.stringContaining(HASH) });

    logCause(logger, error);

    expect(log).toHaveBeenCalledExactlyOnceWith(
      'QueryFailedError 23502: null value in column "needed" of relation "secrets" violates not-null constraint',
    );
  });

  it('should leave out a message that quotes the value', async () => {
    const error = await failure('SELECT * FROM secrets WHERE id = $1', [HASH]);
    expect((error as Error).message).toContain(HASH);

    logCause(logger, error);

    expect(log).toHaveBeenCalledExactlyOnceWith('QueryFailedError 22P02: a value was refused');
  });

  it('should log an error of the connection', () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), {
      code: 'ECONNREFUSED',
    });
    logCause(logger, refused);
    // Node's error for a name with several addresses has no message.
    logCause(logger, Object.assign(new AggregateError([refused]), { code: 'ECONNREFUSED' }));

    expect(log.mock.calls).toEqual([
      ['Error ECONNREFUSED: connect ECONNREFUSED 127.0.0.1:1'],
      ['AggregateError ECONNREFUSED'],
    ]);
  });

  it('should log an error without a code, and what is no error', () => {
    logCause(logger, new TypeError('x is undefined'));
    logCause(logger, 'thrown text');
    expect(log.mock.calls).toEqual([['TypeError: x is undefined'], ['Unknown error']]);
  });

  it('should not log what the answer says already', async () => {
    await ds.query('INSERT INTO secrets (hash, needed) VALUES ($1, 1)', [HASH]);
    logCause(logger, await failure('INSERT INTO secrets (hash, needed) VALUES ($1, 1)', [HASH]));
    logCause(logger, new EntityNotFoundError('UserEntity', { email: 'ann@e.mail' }));
    logCause(logger, new NotFoundException());

    expect(log).not.toHaveBeenCalled();
  });
});
