import type { Readable } from 'node:stream';

import { Logger } from '@nestjs/common';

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

  constructor(private readonly storageService: StorageService) {}

  public _handleFile(_request: unknown, file: MulterFile, callback: Callback): void {
    const { stream, originalname: filename, encoding, mimetype } = file;
    this.storageService.createOne({ file: stream, filename, encoding, mimetype }).then(
      (uploaded) => callback(null, { uploaded }),
      (error) => {
        // Multer reads the rest of the request only if nothing is left unread.
        stream.resume();
        callback(error);
      },
    );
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
