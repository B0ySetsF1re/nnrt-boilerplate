import { describe, expect, it } from 'vitest';

import { api, expectError, signUp, uniqueEmail } from './client.js';

describe('GET /status', () => {
  it('reports every check without a token', async () => {
    const checks = {
      disk: { status: 'up' },
      memory_heap: { status: 'up' },
      memory_rss: { status: 'up' },
      database: { status: 'up' },
    };

    const { status, body } = await api('/status');

    expect(status).toBe(200);
    expect(body).toEqual({
      error: 'Ok',
      data: { status: 'ok', info: checks, error: {}, details: checks },
    });
  });
});

describe('response envelopes', () => {
  it('labels a successful GET, PATCH and DELETE "Ok" and a POST "Created"', async () => {
    const created = await api('/auth/signup', {
      method: 'POST',
      body: {
        firstName: 'Ann',
        lastName: 'Lee',
        role: 'USER',
        email: uniqueEmail(),
        password: 'password1',
      },
    });
    expect([created.status, created.body.error]).toEqual([201, 'Created']);
    expect(Object.keys(created.body).sort()).toEqual(['data', 'error']);

    const { token } = await signUp();
    for (const method of ['GET', 'PATCH', 'DELETE']) {
      const { status, body } = await api('/auth/profile', { method, token });
      expect([method, status, body.error]).toEqual([method, 200, 'Ok']);
      expect(Object.keys(body).sort()).toEqual(['data', 'error']);
    }
  });

  it('wraps an unknown route in the error envelope', async () => {
    // The wording comes from the framework.
    expectError(await api('/nowhere'), 404, 'Not Found', expect.any(String));
  });
});
