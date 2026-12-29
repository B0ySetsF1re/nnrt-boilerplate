import { Module } from '@nestjs/common';

import { ConfigModule } from './config/index.js';
import { DatabaseModule } from './database/index.js';
import { AuthModule } from './modules/auth/index.js';
import { UsersModule } from './modules/users/index.js';

/**
 * [description]
 */
@Module({
  imports: [ConfigModule, DatabaseModule, UsersModule, AuthModule],
})
export class AppModule {}
