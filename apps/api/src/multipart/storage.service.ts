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
   */
  constructor(
    configService: ConfigService,
    @Inject(STORAGE_DRIVER) private readonly driver: StorageDriver,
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
   * Sends the file. Until its first bytes are ready the response is left alone, so that an error
   * can still be answered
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
    try {
      let body: Readable | Buffer[] = source;
      if (resize?.height || resize?.width) {
        const image = sharp().resize({
          ...resize,
          withoutEnlargement: true,
          fastShrinkOnLoad: true,
        });
        body = [await pipeline(source, image, buffer)];
      }

      // The client may leave at any time. Not an error, and there is nobody to answer.
      if (res.destroyed) return;
      res.type(file.mimetype);
      await pipeline(body, res).catch((error) => {
        if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
      });
    } finally {
      // An open file that is only garbage collected ends the process.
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
