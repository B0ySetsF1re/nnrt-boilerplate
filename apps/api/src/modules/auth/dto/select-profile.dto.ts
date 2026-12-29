import { FindOneOptionsDto } from '../../../common/dto/index.js';

import type { UserEntity } from '../../users/entities/index.js';

/**
 * [description]
 */
export class SelectProfileDto extends FindOneOptionsDto<UserEntity> {}
