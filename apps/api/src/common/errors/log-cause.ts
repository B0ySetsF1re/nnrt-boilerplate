import { HttpException, type Logger } from '@nestjs/common';
import { EntityNotFoundError } from 'typeorm';

/**
 * Logs why a database call failed, for a `catch` that answers with something less exact, such as
 * "not found". Says nothing when that answer is the truth: no such row, or a unique value that is
 * taken. An answer (HttpException) has been logged where it was made, if it had to be.
 *
 * Only the name, code and message get into the log, never the error itself: a failed query carries
 * its parameters, password hashes included, and `detail` can hold the whole row.
 */
export function logCause(logger: Logger, error: unknown): void {
  if (error instanceof EntityNotFoundError || error instanceof HttpException) return;
  const code = codeOf(error);
  if (code === '23505') return;

  if (!(error instanceof Error)) return logger.error('Unknown error');
  // Messages of this class ("data exception") quote the value that Postgres couldn't use.
  const message = /^22...$/.test(code) ? 'a value was refused' : error.message;
  logger.error([[error.name, code].filter(Boolean).join(' '), message].filter(Boolean).join(': '));
}

export function codeOf(error: unknown): string {
  const { code } = (error ?? {}) as { code?: unknown };
  return typeof code === 'string' ? code : '';
}
