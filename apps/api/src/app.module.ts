import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { TerminusModule } from '@nestjs/terminus';
import { ThrottlerGuard, ThrottlerModule, seconds } from '@nestjs/throttler';

import { ConfigModule, ConfigService } from './config/index.js';
import { DatabaseModule } from './database/index.js';
import { AuthModule } from './modules/auth/index.js';
import { FilesModule } from './modules/files/index.js';
import { UsersModule } from './modules/users/index.js';
import { MultipartModule } from './multipart/index.js';

import { AppController } from './app.controller.js';

/**
 * [description]
 */
@Module({
  imports: [
    TerminusModule,
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: seconds(config.get<number>('THROTTLE_TTL')),
          limit: config.get<number>('THROTTLE_LIMIT'),
          // As in the old app: a refused request doesn't make the client wait any longer.
          blockDuration: 0,
        },
      ],
    }),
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
  controllers: [AppController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
