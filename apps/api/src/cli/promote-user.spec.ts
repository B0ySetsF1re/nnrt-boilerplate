import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { UserRoleEnum } from '@repo/contracts';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../app.module.js';
import { configureApp, createAdapter } from '../app.setup.js';
import { ConfigService } from '../config/index.js';
import { AuthService } from '../modules/auth/index.js';
import { UserEntity } from '../modules/users/entities/index.js';

import { main, promoteUser } from './promote-user.command.js';

describe('promote-user', () => {
  let app: NestNodeApplication;
  let ds: DataSource;

  const signUp = async () => {
    const email = `${randomUUID()}@e.mail`;
    const { token } = await app.get(AuthService).createUser({
      role: UserRoleEnum.USER,
      firstName: 'Ann',
      lastName: 'Lee',
      password: 'password1',
      email,
    });
    return { email, token };
  };
  const listUsers = async (token: string) => {
    const { port } = app.getHttpServer().address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/api/v1/users`, {
      headers: { authorization: `Bearer ${token}` },
    });
    return response.status;
  };
  const roleOf = async (email: string) =>
    (await ds.getRepository(UserEntity).findOneByOrFail({ email })).role;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestNodeApplication>(createAdapter(new ConfigService()));
    await configureApp(app).listen(0, '127.0.0.1');
    ds = app.get(DataSource);
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(() => app.close());

  it('should give admin access to tokens the user already has', async () => {
    const [user, other] = [await signUp(), await signUp()];
    expect(await listUsers(user.token)).toBe(403);

    await promoteUser(ds, user.email);

    expect(await listUsers(user.token)).toBe(200);
    expect(await listUsers(other.token)).toBe(403);
  });

  it('should reject an unknown email', async () => {
    await expect(promoteUser(ds, 'nobody@e.mail')).rejects.toThrow('User nobody@e.mail not found');
  });

  describe('main', () => {
    // Drop, sync and the sample admin are all on in the test environment.
    it('should promote the user and leave everything else in the database alone', async () => {
      const { email } = await signUp();
      await ds.query('CREATE TABLE precious (id int)');
      await ds.getRepository(UserEntity).delete({ email: 'example@e.mail' });
      vi.spyOn(console, 'log').mockImplementation(() => {});

      expect(await main([email])).toBe(0);

      expect(await roleOf(email)).toBe(UserRoleEnum.ADMIN);
      expect(await ds.query('SELECT * FROM precious')).toEqual([]);
      expect(await ds.getRepository(UserEntity).countBy({ email: 'example@e.mail' })).toBe(0);
    });

    it.each([
      [['nobody@e.mail'], 'User nobody@e.mail not found'],
      [[], 'Usage: npm run user:promote -w @repo/api -- <email>'],
    ])('should fail with a message for %j', async (args, message) => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});

      expect(await main(args)).toBe(1);

      expect(error).toHaveBeenCalledExactlyOnceWith(message);
    });

    // `import.meta.main` is undefined before Node 24.2, and in Vitest.
    it('should do its work when it is run, whatever the Node version', async () => {
      const { email } = await signUp();
      vi.spyOn(console, 'log').mockImplementation(() => {});
      const { argv, exitCode } = process;
      try {
        process.argv = ['node', 'promote-user.js', email];
        await import('./promote-user.js');
        expect(process.exitCode).toBe(0);
        expect(await roleOf(email)).toBe(UserRoleEnum.ADMIN);
      } finally {
        Object.assign(process, { argv, exitCode });
      }
    });

    it('should disconnect, also after an error', async () => {
      const destroy = vi.spyOn(DataSource.prototype, 'destroy');
      vi.spyOn(console, 'error').mockImplementation(() => {});

      await main(['nobody@e.mail']);

      expect(destroy).toHaveBeenCalledOnce();
    });
  });
});
