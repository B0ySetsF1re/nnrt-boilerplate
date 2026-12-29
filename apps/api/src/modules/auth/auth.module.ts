import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';
import { Module } from '@nestjs/common';

import { ConfigService } from '../../config/index.js';

import { UsersModule } from '../users/index.js';

import { JwtStrategy } from './strategies/index.js';

import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

/**
 * [description]
 */
@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      useFactory: (configService: ConfigService) => {
        const expiresIn = configService.get<number>('PASSPORT_EXPIRES');
        return {
          secret: configService.getString('PASSPORT_SECRET'),
          signOptions: Object.assign({}, expiresIn && { expiresIn }),
        };
      },
      inject: [ConfigService],
    }),
    UsersModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
  exports: [PassportModule, JwtModule, AuthService],
})
export class AuthModule {}
