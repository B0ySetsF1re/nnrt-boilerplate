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
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  vi.stubEnv('API_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  return server;
}

function close(server: Server): Promise<unknown> {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(resolve));
}

beforeEach(() => {
  incoming.headers = new Headers();
});

afterEach(async () => {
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
    await api(429, '{"statusCode":429,"message":[null]}');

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
