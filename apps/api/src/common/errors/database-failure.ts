import { HttpException, type Logger, ServiceUnavailableException } from '@nestjs/common';
import { ErrorTypeEnum } from '@repo/contracts';

import { codeOf, logCause } from './log-cause.js';

/** No connection, or none that works. */
const NODE_CODES = [
  'ECONNREFUSED',
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
];
/** Classes of Postgres: connection, sign-in, out of resources, and shutting down or starting. */
const POSTGRES_CODES = /^(08...|28...|53...|57P..)$/;
/** What pg says without a code. */
const MESSAGES = /Connection terminated|timeout exceeded when trying to connect|is not queryable/;

/**
 * What to throw when a database call failed, after logging why: `answer`, or 503 when the database
 * can't be reached. Without that, an outage would look like a wrong password or a missing row.
 */
export function databaseFailure<T extends Error>(
  logger: Logger,
  error: unknown,
  answer: T,
): T | HttpException {
  // From another service, which has logged it.
  if (error instanceof ServiceUnavailableException) return error;
  logCause(logger, error);
  return isOutage(error)
    ? new ServiceUnavailableException(ErrorTypeEnum.SERVICE_UNAVAILABLE)
    : answer;
}

function isOutage(error: unknown): boolean {
  if (!(error instanceof Error) || error instanceof HttpException) return false;
  const code = codeOf(error);
  return code
    ? NODE_CODES.includes(code) || POSTGRES_CODES.test(code)
    : MESSAGES.test(error.message);
}
