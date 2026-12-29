import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { AnyFilesInterceptor, type NodeRequest } from '@nestjs/platform-node';
import { defer, mergeMap, type Observable } from 'rxjs';

import type { MultipartModuleOptions } from '../interfaces/index.js';
import { MULTIPART_MODULE_OPTIONS } from '../multipart.constants.js';
import { StorageEngine, type MulterFile } from '../storage.engine.js';
import { StorageService } from '../storage.service.js';

type UploadRequest = NodeRequest & { files: MulterFile[] };

/**
 * Stores the files of a multipart request and puts each of them, as an UploadedFile, on the body
 * under the name of its field
 */
@Injectable()
export class FileInterceptor implements NestInterceptor {
  /**
   * [description]
   */
  private readonly engine: StorageEngine;

  /**
   * [description]
   */
  private readonly multer: NestInterceptor;

  /**
   * [description]
   * @param storageService [description]
   * @param options [description]
   */
  constructor(
    storageService: StorageService,
    @Optional()
    @Inject(MULTIPART_MODULE_OPTIONS)
    options: MultipartModuleOptions = {},
  ) {
    this.engine = new StorageEngine(storageService);
    this.multer = new (AnyFilesInterceptor({
      storage: this.engine,
      limits: options.limits,
      defParamCharset: 'utf8',
      fileFilter: (_request, { fieldname }, callback) => {
        // class-transformer leaves out names that every object has, such as `toString`, without an
        // error, so nobody would ever learn of the stored file.
        const refused = fieldname in Object.prototype;
        callback(refused ? new BadRequestException('Invalid field name') : null, !refused);
      },
    }))();
  }

  /**
   * [description]
   * @param context [description]
   * @param next    [description]
   */
  public async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<any>> {
    const request = context.switchToHttp().getRequest<UploadRequest>();
    if (!request.is('multipart/*')) throw notMultipart();

    try {
      return await this.multer.intercept(context, {
        handle: () => defer(() => this.fillBody(request)).pipe(mergeMap(() => next.handle())),
      });
    } catch (error) {
      // Nobody hears the answer, but Nest logs any other kind of error as the server's.
      if (this.engine.isAbandoned(request, error)) throw new BadRequestException('Request aborted');
      throw error;
    }
  }

  /** The last file of a field wins. The ones before it are removed. */
  private async fillBody(request: UploadRequest): Promise<void> {
    const byField = new Map(request.files.map((file) => [file.fieldname, file]));
    const replaced = request.files.filter((file) => byField.get(file.fieldname) !== file);

    // What is left here is removed if validation refuses the request.
    request.files = [...byField.values()];
    for (const { fieldname, uploaded } of request.files) request.body[fieldname] = uploaded;

    await Promise.all(replaced.map((file) => this.engine.remove(file)));
  }
}

/** Not an HttpException, since those are answered with a list of messages and the old one wasn't. */
function notMultipart(): Error {
  const status = 406;
  const error = new Error('the request is not multipart');
  return Object.assign(error, { status, statusCode: status, expose: true });
}
