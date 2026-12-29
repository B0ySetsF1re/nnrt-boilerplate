import { PaginationMixin } from '../../../common/dto/index.js';

import { FileEntity } from '../entities/index.js';

/**
 * [description]
 */
export class PaginationFilesDto extends PaginationMixin(FileEntity) {
  /**
   * [description]
   * @param result
   * @param total
   */
  constructor([result, total]: [FileEntity[], number]) {
    super();
    Object.assign(this, { result, total });
  }
}
