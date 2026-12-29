import type { IncomingMessage } from 'node:http';
import type { Readable } from 'node:stream';

import { HttpException, Logger } from '@nestjs/common';

import { clientLeft } from './client-left.js';
import type { UploadedFile } from './dto/index.js';
import type { StorageService } from './storage.service.js';

/** The parts of Multer's file object that are used here. */
export interface MulterFile {
  readonly fieldname: string;
  readonly originalname: string;
  readonly encoding: string;
  readonly mimetype: string;
  /** Only while the file is being received. */
  readonly stream: Readable;
  /** Added by the engine once the file is stored. */
  readonly uploaded?: UploadedFile;
}

type Callback = (error: Error | null, info?: Pick<MulterFile, 'uploaded'>) => void;

/** Lets Multer keep its files in the StorageService. */
export class StorageEngine {
  private readonly logger = new Logger(StorageEngine.name);
  /** What went wrong while the client was still there, so not because it left. */
  private readonly failures = new WeakSet<Error>();

  constructor(private readonly storageService: StorageService) {}

  public _handleFile(request: IncomingMessage, file: MulterFile, callback: Callback): void {
    const { stream, originalname: filename, encoding, mimetype } = file;
    this.storageService.createOne({ file: stream, filename, encoding, mimetype }).then(
      (uploaded) => callback(null, { uploaded }),
      (error) => {
        if (!clientLeft(request)) this.failures.add(error);
        // The file had arrived, so the store failed, and Multer may have given up already.
        else if (stream.readableEnded && !(error instanceof HttpException)) {
          this.logger.error(`Could not store a file: ${error}`);
        }
        // Multer reads the rest of the request only if nothing is left unread.
        stream.resume();
        callback(error);
      },
    );
  }

  /** Whether the request failed only because its client left. */
  public isAbandoned(request: IncomingMessage, error: Error): boolean {
    return clientLeft(request) && !this.failures.has(error);
  }

  /** Multer calls this for every stored file of a request that fails. */
  public _removeFile(_request: unknown, file: MulterFile, callback: Callback): void {
    this.remove(file).then(() => callback(null));
  }

  /** Never fails: the request has its answer already, and the file is only left over. */
  public async remove({ uploaded }: MulterFile): Promise<void> {
    try {
      await this.storageService.deleteOne(uploaded.filename);
    } catch (error) {
      this.logger.error(`Could not remove ${uploaded.filename}: ${error}`);
    }
  }
}
