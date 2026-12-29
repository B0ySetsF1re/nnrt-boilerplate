import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiFetch, getApiStatus } from './api.js';

const incoming = vi.hoisted(() => ({ headers: new Headers() }));

// Outside Next there is no request to read, and `server-only` throws outside a server bundle.
vi.mock('next/headers', () => ({ headers: async () => incoming.headers }));
vi.mock('server-only', () => ({}));

const servers: Server[] = [];
let received: { url?: string; headers: IncomingHttpHeaders };

/** An API that answers every request the same way, or, with no status, never. */
async function api(status?: number, body = '{"error":"","data":{"status":"ok"}}'): Promise<Server> {
  const server = createServer((request, response) => {
    received = { url: request.url, headers: request.headers };
    if (status) response.writeHead(status, { 'content-type': 'application/json' }).end(body);
  });
  vi.stubEnv('API_URL', await listen(server));
  return server;
}

/** Starts the server, which is closed after the test, and returns its address. */
async function listen(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function close(server: Server): Promise<unknown> {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(resolve));
}

beforeEach(() => {
  incoming.headers = new Headers();
});

// Failures are logged with their stack, which would bury the test results.
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await Promise.all(servers.splice(0).map(close));
});

describe('getApiStatus', () => {
  it('is ok for a healthy API', async () => {
    await api(200);

    await expect(getApiStatus()).resolves.toBe('ok');
    expect(received.url).toBe('/api/v1/status');
  });

  it('is ok when the API answers that this visitor is over the limit', async () => {
    await api(429, '{"statusCode":429,"message":["Too Many Requests"]}');

    await expect(getApiStatus()).resolves.toBe('ok');
  });

  it('is unavailable for a 503', async () => {
    await api(503, '{"statusCode":503,"message":["Service Unavailable"]}');

    await expect(getApiStatus()).resolves.toBe('unavailable');
  });

  it.each(['<html></html>', '{}', 'null', '"ok"'])(
    'is unavailable for a 200 with %s',
    async (body) => {
      await api(200, body);

      await expect(getApiStatus()).resolves.toBe('unavailable');
    },
  );

  it('is unavailable when the connection is refused', async () => {
    await close(await api(200));

    await expect(getApiStatus()).resolves.toBe('unavailable');
  });

  it('is unavailable when the API never answers', { timeout: 5000 }, async () => {
    await api();

    await expect(getApiStatus()).resolves.toBe('unavailable');
  });

  it('is unavailable when the body stalls after the headers', { timeout: 5000 }, async () => {
    const server = await api();
    server.removeAllListeners('request').on('request', (_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' }).write('{"data":');
    });

    await expect(getApiStatus()).resolves.toBe('unavailable');
  });

  it.each([301, 302, 303, 307, 308])(
    'is unavailable for a %i, and does not follow it',
    async (status) => {
      const followed = vi.fn();
      const elsewhere = createServer((_request, response) => {
        followed();
        response.end('{"data":{"status":"ok"}}');
      });
      const location = await listen(elsewhere);
      const server = await api();
      server.removeAllListeners('request').on('request', (_request, response) => {
        response.writeHead(status, { location }).end();
      });
      incoming.headers = new Headers({ 'x-forwarded-for': '203.0.113.7' });

      await expect(getApiStatus()).resolves.toBe('unavailable');
      expect(followed).not.toHaveBeenCalled();
    },
  );

  it.each(['/', '//'])('accepts an API_URL that ends in %s', async (slash) => {
    await api(200);
    vi.stubEnv('API_URL', `${process.env.API_URL}${slash}`);

    await expect(getApiStatus()).resolves.toBe('ok');
    expect(received.url).toBe('/api/v1/status');
  });

  it('is unavailable without API_URL', async () => {
    vi.stubEnv('API_URL', undefined);

    await expect(getApiStatus()).resolves.toBe('unavailable');
  });
});

describe('apiFetch', () => {
  it('returns the data of the envelope', async () => {
    await api(200, '{"error":"","data":{"id":"1"}}');

    await expect(apiFetch('/users/1')).resolves.toEqual({ id: '1' });
    expect(received.url).toBe('/api/v1/users/1');
  });

  it('throws on a non-2xx status', async () => {
    await api(404, '{"statusCode":404,"message":["USER_NOT_FOUND"]}');

    await expect(apiFetch('/users/1')).rejects.toThrow('404');
  });

  it('does not follow a redirect, even when asked to', async () => {
    const server = await api();
    server.removeAllListeners('request').on('request', (_request, response) => {
      response.writeHead(302, { location: '/elsewhere' }).end();
    });

    await expect(apiFetch('/status', { redirect: 'follow' })).rejects.toThrow('302');
  });

  it('keeps the time limit when the caller passes a signal', { timeout: 5000 }, async () => {
    await api();
    const { signal } = new AbortController();

    await expect(apiFetch('/status', { signal })).rejects.toThrow('timeout');
  });

  it("stops when the caller's signal aborts", async () => {
    await api();

    await expect(apiFetch('/status', { signal: AbortSignal.timeout(50) })).rejects.toThrow(
      'timeout',
    );
  }, 2000);

  it('passes on the incoming x-forwarded-for as it is', async () => {
    await api(200);
    incoming.headers = new Headers({ 'x-forwarded-for': '203.0.113.7, 198.51.100.2' });

    await apiFetch('/status', { headers: { accept: 'application/json' } });

    expect(received.headers['x-forwarded-for']).toBe('203.0.113.7, 198.51.100.2');
    expect(received.headers.accept).toBe('application/json');
  });

  it('sends no x-forwarded-for when none came in', async () => {
    await api(200);

    await apiFetch('/status');

    expect(received.headers).not.toHaveProperty('x-forwarded-for');
  });
});
