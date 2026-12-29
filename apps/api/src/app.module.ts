import { Module } from '@nestjs/common';

import { ConfigModule, ConfigService } from './config/index.js';
import { DatabaseModule } from './database/index.js';
import { AuthModule } from './modules/auth/index.js';
import { FilesModule } from './modules/files/index.js';
import { UsersModule } from './modules/users/index.js';
import { MultipartModule } from './multipart/index.js';

/**
 * [description]
 */
@Module({
  imports: [
    MultipartModule.registerAsync({
      useFactory: (config: ConfigService) => ({
        limits: {
          fileSize: config.get<number>('STORE_FILE_SIZE'),
        },
      }),
      inject: [ConfigService],
    }),
    DatabaseModule,
    ConfigModule,
    FilesModule,
    UsersModule,
    AuthModule,
  ],
})
export class AppModule {}
