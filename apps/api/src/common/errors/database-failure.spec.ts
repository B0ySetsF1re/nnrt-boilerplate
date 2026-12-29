import { type AddressInfo, createServer } from 'node:net';

import {
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ErrorTypeEnum } from '@repo/contracts';
import { DataSource, EntityNotFoundError, QueryFailedError } from 'typeorm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfigService } from '../../config/index.js';
import { dataSourceOptions } from '../../database/options.js';

import { databaseFailure } from './database-failure.js';

describe('databaseFailure', () => {
  const logger = new Logger('SomeService');
  const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
  const answer = new NotFoundException(ErrorTypeEnum.USER_NOT_FOUND);
  const unavailable = new ServiceUnavailableException(ErrorTypeEnum.SERVICE_UNAVAILABLE);

  const withCode = (code: string) => Object.assign(new Error('some text'), { code });
  const failedQuery = (cause: Error) => new QueryFailedError('SELECT 1', [], cause);

  afterEach(() => log.mockClear());

  it.each([
    ['refused', withCode('ECONNREFUSED')],
    ['refused at every address', Object.assign(new AggregateError([]), { code: 'ECONNREFUSED' })],
    ['reset during a query', failedQuery(withCode('ECONNRESET'))],
    ['host without an address', withCode('ENOTFOUND')],
    ['Postgres shutting down', failedQuery(withCode('57P01'))],
    ['Postgres starting', withCode('57P03')],
    ['too many connections', withCode('53300')],
    ['password refused', withCode('28P01')],
    // The driver gives these no code.
    ['connection lost', failedQuery(new Error('Connection terminated unexpectedly'))],
    ['connection too slow', new Error('timeout exceeded when trying to connect')],
    [
      'connection lost before',
      failedQuery(new Error('Client has encountered a connection error and is not queryable')),
    ],
  ])('should answer 503 and log the cause: %s', (_, error) => {
    expect(databaseFailure(logger, error, answer)).toEqual(unavailable);
    expect(log).toHaveBeenCalledOnce();
  });

  it('should answer 503 when the server takes the connection and says nothing', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const options: any = dataSourceOptions(new ConfigService());
    expect(options.connectTimeoutMS).toBe(10_000);

    const error = await new DataSource({ ...options, port, connectTimeoutMS: 100 })
      .initialize()
      .catch((e) => e);
    server.close();

    expect(databaseFailure(logger, error, answer)).toEqual(unavailable);
  });

  it.each([
    ['no such row', new EntityNotFoundError('UserEntity', {}), 0],
    ['value taken', failedQuery(withCode('23505')), 0],
    ['value refused', failedQuery(withCode('22P02')), 1],
    ['mistake in the code', new TypeError('x is undefined'), 1],
  ])('should keep the answer of the caller: %s', (_, error, lines) => {
    expect(databaseFailure(logger, error, answer)).toBe(answer);
    expect(log).toHaveBeenCalledTimes(lines);
  });

  it('should pass on a 503 of another service, and no other answer of it', () => {
    const unauthorized = new UnauthorizedException();
    expect(databaseFailure(logger, unavailable, unauthorized)).toBe(unavailable);
    expect(databaseFailure(logger, answer, unauthorized)).toBe(unauthorized);
    expect(log).not.toHaveBeenCalled();
  });
});
