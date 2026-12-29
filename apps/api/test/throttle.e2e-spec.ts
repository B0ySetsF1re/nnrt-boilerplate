import { setTimeout } from 'node:timers/promises';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type RunningApi, startApi } from './setup/api.js';

describe('rate limiting', () => {
  let behindProxies: RunningApi;
  let direct: RunningApi;
  let brief: RunningApi;

  /** The status code of each request, one after the other. */
  const get = async (api: RunningApi, path: string, ...forwardedFor: string[]) => {
    const codes: number[] = [];
    for (const value of forwardedFor) {
      const response = await fetch(`${api.origin}/api/v1${path}`, {
        headers: { 'x-forwarded-for': value },
      });
      codes.push(response.status);
    }
    return codes;
  };

  beforeAll(async () => {
    const limit = { THROTTLE_LIMIT: '2', THROTTLE_TTL: '60' };
    // One after the other, so that afterAll knows every one that did start.
    behindProxies = await startApi({ ...limit, TRUST_PROXY_HOPS: '2' });
    direct = await startApi({ ...limit, TRUST_PROXY_HOPS: '0' });
    brief = await startApi({ ...limit, THROTTLE_TTL: '3' });
  });

  afterAll(async () => {
    await Promise.all([behindProxies, direct, brief].map((api) => api?.stop()));
  });

  it('should refuse the third request with the headers of the old app', async () => {
    const answers = [];
    for (let i = 0; i < 3; i++) answers.push(await fetch(`${direct.origin}/api/v1/status`));

    expect(answers.map(({ status }) => status)).toEqual([200, 200, 429]);
    expect(answers.map(({ headers }) => headers.get('x-ratelimit-limit'))).toEqual([
      '2',
      '2',
      null,
    ]);
    expect(answers.map(({ headers }) => headers.get('x-ratelimit-remaining'))).toEqual([
      '1',
      '0',
      null,
    ]);
    // THROTTLE_TTL is in seconds.
    expect(Number(answers[2].headers.get('retry-after'))).toBeGreaterThan(55);
    expect(Number(answers[2].headers.get('retry-after'))).toBeLessThanOrEqual(60);
    expect(await answers[2].json()).toEqual({
      statusCode: 429,
      message: ['Too Many Requests'],
    });
  });

  it('should count each route on its own', async () => {
    const client = '5.5.5.5, 9.9.9.9';
    expect(await get(behindProxies, '/status', client, client, client)).toEqual([200, 200, 429]);
    // Signed out, but counted before that is checked.
    expect(await get(behindProxies, '/files', client, client, client)).toEqual([401, 401, 429]);
  });

  it('should give each client behind the proxies its own limit', async () => {
    const [ann, bob] = ['1.1.1.1, 9.9.9.9', '2.2.2.2, 9.9.9.9'];
    expect(await get(behindProxies, '/status', ann, ann, ann)).toEqual([200, 200, 429]);
    expect(await get(behindProxies, '/status', bob, bob, bob)).toEqual([200, 200, 429]);
  });

  it('should not give a client a new limit for an X-Forwarded-For of its own', async () => {
    // CloudFront adds the real address, 3.3.3.3, after whatever the client sent.
    const spoofed = ['6.6.6.1', '6.6.6.2', '6.6.6.3'].map((ip) => `${ip}, 3.3.3.3, 9.9.9.9`);
    expect(await get(behindProxies, '/status', ...spoofed)).toEqual([200, 200, 429]);
    // Without proxies the header can only come from the client.
    expect(await get(direct, '/files', '6.6.6.1', '6.6.6.2', '6.6.6.3')).toEqual([401, 401, 429]);
  });

  it('should not limit status/live', async () => {
    const same = Array.from({ length: 10 }, () => '4.4.4.4, 9.9.9.9');
    expect(await get(behindProxies, '/status/live', ...same)).toEqual(same.map(() => 200));
  });

  it('should let a client in again when its first request is old enough', async () => {
    const same = '';
    expect(await get(brief, '/status', same, same)).toEqual([200, 200]);
    // Refused requests don't make the wait longer.
    await setTimeout(1500);
    expect(await get(brief, '/status', same)).toEqual([429]);
    await setTimeout(1700);
    expect(await get(brief, '/status', same)).toEqual([200]);
  });
});

describe('rate limit settings', () => {
  // Without this, the first two would turn the limit off, and the others make limited routes
  // answer 500 while status/live, which the load balancer asks, stays 200.
  it.each([
    ['THROTTLE_TTL', '0'],
    ['THROTTLE_TTL', 'null'],
    ['THROTTLE_TTL', '60s'],
    ['THROTTLE_LIMIT', 'abc'],
  ])('should refuse to start with %s=%s', async (key, value) => {
    const started = startApi({ [key]: value }).then((api) => api.stop());
    await expect(started).rejects.toThrow(`${key} must be`);
  });
});
