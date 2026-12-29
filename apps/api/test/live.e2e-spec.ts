import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { promisify } from 'node:util';

import { ErrorTypeEnum, UserRoleEnum } from '@repo/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type RunningApi, freePort, startApi } from './setup/api.js';

/** Needs Docker: this Postgres is stopped during the test, so it can't be the one others use. */
describe('without a database', () => {
  const container = `nnrtbp-e2e-${randomUUID().slice(0, 8)}`;
  const run = promisify(execFile);
  const docker = async (...args: string[]) => (await run('docker', args)).stdout.trim();

  let api: RunningApi;

  beforeAll(async () => {
    const port = await freePort();
    const password = ['-e', 'POSTGRES_PASSWORD=postgres'];
    const publish = ['-p', `127.0.0.1:${port}:5432`];
    await docker('run', '-d', '--name', container, ...password, ...publish, 'postgres:18-alpine');

    const ready = () =>
      docker('exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres').then(
        () => true,
        () => false,
      );
    while (!(await ready())) {
      if ((await docker('inspect', '-f', '{{.State.Running}}', container)) !== 'true') {
        const { stdout, stderr } = await run('docker', ['logs', container]);
        throw new Error(`Postgres stopped while starting:\n${stdout}${stderr}`);
      }
      await setTimeout(200);
    }

    api = await startApi({
      TYPEORM_HOST: '127.0.0.1',
      TYPEORM_PORT: `${port}`,
      TYPEORM_DATABASE: 'postgres',
      TYPEORM_USERNAME: 'postgres',
      TYPEORM_PASSWORD: 'postgres',
    });
  });

  afterAll(async () => {
    await api?.stop();
    await docker('rm', '-f', '-v', container);
  });

  it('should keep answering status/live, and answer 503 where the database is needed', async () => {
    const send = async (method: string, path: string, body?: object, token?: string) => {
      const response = await fetch(`${api.origin}/api/v1${path}`, {
        method,
        headers: {
          ...(body && { 'content-type': 'application/json' }),
          ...(token && { authorization: `Bearer ${token}` }),
        },
        body: body && JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    };
    const credentials = { email: 'example@e.mail', password: 'password' };
    const signIn = () => send('POST', '/auth/signin', credentials);
    const live = { status: 200, body: { error: 'Ok', data: { status: 'ok' } } };

    expect(await send('GET', '/status/live')).toEqual(live);
    expect((await send('GET', '/status')).status).toBe(200);
    const signedIn = await signIn();
    expect(signedIn.status).toBe(201);
    const { token } = signedIn.body.data;
    expect(api.output()).not.toContain('ERROR');

    await docker('stop', container);

    expect(await send('GET', '/status')).toEqual({
      status: 503,
      body: {
        error: { database: { status: 'down' } },
        statusCode: 503,
        message: ['Service Unavailable Exception'],
      },
    });
    expect(await send('GET', '/status/live')).toEqual(live);

    const unavailable = {
      status: 503,
      body: {
        error: 'Service Unavailable',
        statusCode: 503,
        message: [ErrorTypeEnum.SERVICE_UNAVAILABLE],
      },
    };
    expect(await signIn()).toEqual(unavailable);
    // The health check logs a line of its own.
    const errors = api
      .output()
      .split('\n')
      .filter((line) => line.includes('[UsersService]'));
    expect(errors).toEqual([expect.stringMatching(/ERROR.*Error( \w+)?: .*(connect|ECONN)/i)]);
    expect(errors[0]).not.toMatch(/example@e\.mail|password/);

    const signUp = {
      ...credentials,
      email: 'new@e.mail',
      firstName: 'Ann',
      lastName: 'Lee',
      role: UserRoleEnum.USER,
    };
    expect(await send('POST', '/auth/signup', signUp)).toEqual(unavailable);
    // The token is good, but its user can't be read.
    expect(await send('GET', '/auth/profile', undefined, token)).toEqual(unavailable);
    expect(await send('GET', '/files', undefined, token)).toEqual(unavailable);
    // Open to everyone, so here it is the file that can't be read.
    expect(await send('GET', `/files/download/${randomUUID()}`)).toEqual(unavailable);
  });
});
