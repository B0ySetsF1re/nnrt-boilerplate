import { PaginationMixin } from '../../../common/dto/index.js';

import { UserEntity } from '../entities/index.js';

/**
 * [description]
 */
export class PaginationUsersDto extends PaginationMixin(UserEntity) {
  /**
   * [description]
   * @param result
   * @param total
   */
  constructor([result, total]: [UserEntity[], number]) {
    super();
    Object.assign(this, { result, total });
  }
}
