import { PickType } from '@nestjs/swagger';

import { CreateUserDto } from '../../users/index.js';

/**
 * [description]
 */
export class CredentialsDto extends PickType(CreateUserDto, ['email', 'password']) {}
