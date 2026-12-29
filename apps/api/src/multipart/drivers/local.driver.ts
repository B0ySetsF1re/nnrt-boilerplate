import { mkdirSync } from 'node:fs';
import { open, rm, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { Logger, NotFoundException } from '@nestjs/common';
import { ErrorTypeEnum } from '@repo/contracts';

import type { StorageDriver } from './storage-driver.js';

/** Keeps files in one folder on disk. */
export class LocalDriver implements StorageDriver {
  private readonly logger = new Logger(LocalDriver.name);
  private readonly destination: string;

  constructor(destination: string) {
    this.destination = resolve(destination);
    mkdirSync(this.destination, { recursive: true, mode: 0o700 });
  }

  public async write(key: string, body: Readable): Promise<void> {
    const path = this.pathOf(key);
    // Opened before anything can fail, so that the file can't appear after it was removed.
    const handle = await open(path, 'w', 0o600);
    try {
      await pipeline(body, handle.createWriteStream());
    } catch (error) {
      await rm(path, { force: true }).catch((cause) =>
        this.logger.error(`Could not remove ${key}: ${cause}`),
      );
      throw error;
    }
  }

  public async read(key: string): Promise<Readable> {
    const handle = await open(this.pathOf(key)).catch(rethrow);
    return handle.createReadStream();
  }

  public async remove(key: string): Promise<void> {
    await unlink(this.pathOf(key)).catch(rethrow);
  }

  /** Keys are made by the API, but one that points elsewhere must never be followed. */
  private pathOf(key: string): string {
    const path = resolve(this.destination, key);
    if (dirname(path) !== this.destination) {
      throw new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);
    }
    return path;
  }
}

function rethrow(error: NodeJS.ErrnoException): never {
  if (error.code === 'ENOENT') throw new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);
  throw error;
}
