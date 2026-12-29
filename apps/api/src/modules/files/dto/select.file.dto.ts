import { FindOneOptionsDto } from '../../../common/dto/index.js';

import type { FileEntity } from '../entities/index.js';

/**
 * [description]
 */
export class SelectFileDto extends FindOneOptionsDto<FileEntity> {}
