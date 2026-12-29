import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { promisify } from 'node:util';

import { ErrorTypeEnum } from '@repo/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type RunningApi, freePort, startApi } from './setup/api.js';

/** Needs Docker: this Postgres is stopped during the test, so it can't be the one others use. */
describe('without a database', () => {
  const container = `nftbp-e2e-${randomUUID().slice(0, 8)}`;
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

  it('should keep answering status/live, and log why sign-in fails', async () => {
    const signIn = async () => {
      const response = await fetch(`${api.origin}/api/v1/auth/signin`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'example@e.mail', password: 'password' }),
      });
      return { status: response.status, body: await response.json() };
    };
    const get = async (path: string) => {
      const response = await fetch(`${api.origin}/api/v1${path}`);
      return { status: response.status, body: await response.json() };
    };
    const live = { status: 200, body: { error: 'Ok', data: { status: 'ok' } } };
    expect(await get('/status/live')).toEqual(live);
    expect((await get('/status')).status).toBe(200);
    expect((await signIn()).status).toBe(201);
    expect(api.output()).not.toContain('ERROR');

    await docker('stop', container);

    expect(await get('/status')).toEqual({
      status: 503,
      body: { error: { database: { status: 'down' } }, statusCode: 503, message: [null] },
    });
    expect(await get('/status/live')).toEqual(live);

    // The answer of the first version. The log tells it from a wrong password.
    expect(await signIn()).toEqual({
      status: 401,
      body: {
        error: 'Unauthorized',
        statusCode: 401,
        message: [ErrorTypeEnum.AUTH_INCORRECT_CREDENTIALS],
      },
    });
    // The health check logs a line of its own.
    const errors = api
      .output()
      .split('\n')
      .filter((line) => line.includes('[UsersService]'));
    expect(errors).toEqual([expect.stringMatching(/ERROR.*Error( \w+)?: .*(connect|ECONN)/i)]);
    expect(errors[0]).not.toMatch(/example@e\.mail|password/);
  });
});
