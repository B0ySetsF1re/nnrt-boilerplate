import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { UserRoleEnum } from '@repo/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../../../app.module.js';
import { configureApp, createAdapter } from '../../../app.setup.js';
import { ConfigService } from '../../../config/index.js';
import { AuthService } from '../../auth/index.js';

// Over HTTP, because the global ValidationPipe converts the values before they are checked.
describe('role in a request', () => {
  let app: NestNodeApplication;
  let token: string;

  const send = async (method: string, path: string, body: object) => {
    const { port } = app.getHttpServer().address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}/api/v1${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const newUser = (role: unknown) => ({
    firstName: 'Ann',
    lastName: 'Lee',
    email: `${randomUUID()}@e.mail`,
    password: 'password1',
    role,
  });

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestNodeApplication>(createAdapter(new ConfigService()), {
      logger: false,
    });
    await configureApp(app).listen(0, '127.0.0.1');
    const admin = { email: 'example@e.mail', password: 'password' };
    token = (await app.get(AuthService).createToken(admin)).token;
  });

  afterAll(() => app.close());

  describe.each([
    ['POST', '/auth/signup'],
    ['POST', '/users'],
    ['PATCH', `/users/${randomUUID()}`],
  ])('%s %s', (method, path) => {
    it.each([{}, { a: 1 }, [], [{}], [UserRoleEnum.USER], 1, 0, true].map((role) => [role]))(
      'should answer 400 for %j',
      async (role) => {
        const body = method === 'PATCH' ? { role } : newUser(role);
        expect(await send(method, path, body)).toEqual({
          status: 400,
          body: {
            error: 'Bad Request',
            statusCode: 400,
            message: [expect.stringMatching(/^role must be /)],
          },
        });
      },
    );
  });

  it('should still accept a valid role', async () => {
    const { status, body } = await send('POST', '/users', newUser(UserRoleEnum.ADMIN));
    expect(status).toBe(201);
    expect(body.data.role).toBe(UserRoleEnum.ADMIN);
  });
});
