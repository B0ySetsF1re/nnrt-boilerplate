import type { Readable } from 'node:stream';

export const STORAGE_DRIVER: unique symbol = Symbol('STORAGE_DRIVER');

/** Where uploaded files are kept. */
export interface StorageDriver {
  /** Stores the whole body, or rejects and leaves nothing under the key. */
  write(key: string, body: Readable, contentType: string): Promise<void>;
  /** Rejects with NotFoundException(FILE_NOT_FOUND) only when the file is missing. */
  read(key: string): Promise<Readable>;
  /** Rejects with NotFoundException(FILE_NOT_FOUND) only when the file is missing. */
  remove(key: string): Promise<void>;
}
