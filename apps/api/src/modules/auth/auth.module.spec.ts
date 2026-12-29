import { randomUUID } from 'node:crypto';

import { JwtService } from '@nestjs/jwt';
import { Test, type TestingModule } from '@nestjs/testing';
import { UserRoleEnum } from '@repo/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfigModule } from '../../config/index.js';
import { DatabaseModule } from '../../database/index.js';

import { AuthModule } from './auth.module.js';
import { AuthService } from './auth.service.js';
import { JwtStrategy } from './strategies/index.js';

describe('AuthModule', () => {
  let module: TestingModule;

  const signUp = async (env: Record<string, string>) => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    module = await Test.createTestingModule({
      imports: [ConfigModule, DatabaseModule, AuthModule],
    }).compile();
    return module.get(AuthService).createUser({
      role: UserRoleEnum.USER,
      email: `${randomUUID()}@e.mail`,
      password: 'password1',
      firstName: 'Ann',
      lastName: 'Lee',
    });
  };

  afterEach(async () => {
    vi.unstubAllEnvs();
    await module.close();
  });

  it('should make tokens that never expire when PASSPORT_EXPIRES is 0', async () => {
    const { token, expiresIn } = await signUp({ PASSPORT_EXPIRES: '0' });
    expect(expiresIn).toBe(0);
    expect(module.get(JwtService).decode(token)).toEqual({
      id: expect.any(String),
      ppid: expect.any(String),
      iat: expect.any(Number),
    });
  });

  it('should make tokens that last PASSPORT_EXPIRES seconds', async () => {
    const { token, expiresIn } = await signUp({ PASSPORT_EXPIRES: '3600' });
    const { iat, exp } = module.get(JwtService).decode(token);
    expect(expiresIn).toBe(3600);
    expect(exp - iat).toBe(3600);
  });

  // Read as a number, the last digits would be lost.
  it('should use a secret of digits as it is', async () => {
    const secret = '12345678901234567890123456789012';
    const { token } = await signUp({ PASSPORT_SECRET: secret });
    expect(new JwtService().verify(token, { secret })).toHaveProperty('id');
  });

  it('should not load the password hash to check a token', async () => {
    const { token } = await signUp({});
    const user = await module.get(JwtStrategy).validate(module.get(JwtService).decode(token));
    expect(user.role).toBe(UserRoleEnum.USER);
    expect(user).not.toHaveProperty('password');
  });
});
