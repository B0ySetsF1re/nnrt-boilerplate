import { FindOneOptionsDto } from '../../../common/dto/index.js';

import type { UserEntity } from '../entities/index.js';

/**
 * [description]
 */
export class SelectUserDto extends FindOneOptionsDto<UserEntity> {}
