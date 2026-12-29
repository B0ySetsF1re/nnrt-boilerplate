import { randomBytes } from 'node:crypto';
import { extname } from 'node:path';
import { Transform, pipeline as pipe, type Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';

import {
  Inject,
  Injectable,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { NodeResponse } from '@nestjs/platform-node';
import sharp, { type ResizeOptions } from 'sharp';

import { ConfigService } from '../config/index.js';

import { STORAGE_DRIVER, type StorageDriver } from './drivers/index.js';
import type { IncomingFile } from './interfaces/index.js';
import { UploadedFile } from './dto/index.js';
import { STORAGE_LIMITS, type StorageLimits } from './storage-limits.js';

/** The largest side that sharp accepts. No image is larger, and none is ever enlarged. */
const MAX_SIDE = 100_000_000;

/**
 * [description]
 */
@Injectable()
export class StorageService {
  /**
   * [description]
   */
  private readonly allowedTypes: string[];

  /**
   * [description]
   * @param configService [description]
   * @param driver        [description]
   * @param limits        [description]
   */
  constructor(
    configService: ConfigService,
    @Inject(STORAGE_DRIVER) private readonly driver: StorageDriver,
    @Inject(STORAGE_LIMITS) private readonly limits: StorageLimits,
  ) {
    this.allowedTypes = configService.get('STORE_MIME_TYPE');
  }

  /**
   * Stores the file under a random name. When it fails, nothing is stored
   * @param data  [description]
   */
  public async createOne(data: IncomingFile): Promise<UploadedFile> {
    const { file, encoding, mimetype, filename: title } = data;
    if (!this.allowedTypes.includes(mimetype)) throw new UnsupportedMediaTypeException();

    const filename = randomBytes(16).toString('hex');
    let fileSize = 0;

    const body = new Transform({
      transform(chunk, _encoding, callback) {
        fileSize += chunk.length;
        callback(null, chunk);
      },
      // Only known now. Failing here means that the driver never sees a complete body.
      flush(callback) {
        callback(file.truncated ? new PayloadTooLargeException() : null);
      },
    });
    // A failure of the file fails `body` too, which the driver reports.
    pipe(file, body, () => undefined);

    try {
      await this.driver.write(filename, body, mimetype);
    } catch (error) {
      body.destroy();
      throw error;
    }

    return new UploadedFile({
      extname: extname(title),
      filename,
      mimetype,
      encoding,
      title,
      fileSize: fileSize.toString(),
    });
  }

  /**
   * Sends the file. The response is left alone until there is something to send, so that an error
   * before that can still be answered
   * @param res     [description]
   * @param file    [description]
   * @param resize  [description]
   */
  public async selectOne(
    res: NodeResponse,
    file: Pick<UploadedFile, 'filename' | 'mimetype'>,
    resize?: ResizeOptions,
  ): Promise<void> {
    const source = await this.driver.read(file.filename);
    // An open file that is only garbage collected ends the process.
    res.once('close', () => source.destroy());

    let sourceError: Error;
    try {
      const chunks = chunksOf(source, this.limits.idleMs, (error) => {
        if (!res.destroyed) sourceError = error;
      });
      let body: AsyncIterable<Buffer> | Buffer[];
      if (resize?.height || resize?.width) {
        const image = sharp().resize({
          ...resize,
          width: resize.width && Math.min(resize.width, MAX_SIDE),
          height: resize.height && Math.min(resize.height, MAX_SIDE),
          withoutEnlargement: true,
          fastShrinkOnLoad: true,
        });
        body = [await pipeline(chunks, image, buffer)];
      } else {
        body = startingWith(await chunks.next(), chunks);
      }

      if (res.destroyed) return;
      res.type(file.mimetype);
      // Nothing was sent for a while. That is the client's doing only if something is waiting.
      res.setTimeout(this.limits.idleMs, () => {
        if (res.writableLength > 0) res.destroy();
      });
      await pipeline(body, res);
    } catch (error) {
      // Otherwise the client left. Not an error, and there is nobody to answer.
      if (sourceError || !res.destroyed) throw sourceError ?? error;
    } finally {
      source.destroy();
    }
  }

  /**
   * [description]
   * @param filename {string} [description]
   */
  public async deleteOne(filename: string): Promise<void> {
    await this.driver.remove(filename);
  }
}

/** Fails when the source is asked for more and sends nothing for `idleMs`. */
async function* chunksOf(
  source: Readable,
  idleMs: number,
  onError: (error: Error) => void,
): AsyncGenerator<Buffer, void> {
  const giveUp = () => source.destroy(new Error(`The store sent nothing for ${idleMs} ms`));
  let timer = setTimeout(giveUp, idleMs);
  try {
    for await (const chunk of source) {
      clearTimeout(timer);
      yield chunk;
      timer = setTimeout(giveUp, idleMs);
    }
  } catch (error) {
    onError(error);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function* startingWith(
  first: IteratorResult<Buffer, void>,
  rest: AsyncGenerator<Buffer, void>,
): AsyncGenerator<Buffer, void> {
  if (first.done === false) yield first.value;
  yield* rest;
}
