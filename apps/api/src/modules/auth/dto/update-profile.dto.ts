import { OmitType } from '@nestjs/swagger';

import { UpdateUserDto } from '../../users/index.js';

/**
 * [description]
 */
export class UpdateProfileDto extends OmitType(UpdateUserDto, ['role']) {}
