import type { AddressInfo } from 'node:net';

import { Body, Controller, Get, Ip, NotFoundException, Post, Query } from '@nestjs/common';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { ErrorTypeEnum } from '@repo/contracts';
import { IsString } from 'class-validator';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FindManyOptionsDto } from './common/dto/index.js';
import { ConfigModule, ConfigService } from './config/index.js';

import { configureApp, createAdapter } from './app.setup.js';

class ThingDto {
  @IsString()
  public readonly title: string;
}

@Controller('things')
class ThingsController {
  @Get()
  public list(@Query() query: FindManyOptionsDto<any>) {
    return { order: query.order, skip: query.skip };
  }

  @Post()
  public create(@Body() { title }: ThingDto) {
    return { title };
  }

  @Get('missing')
  public missing() {
    throw new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);
  }

  @Get('broken')
  public broken() {
    throw new Error('secret detail');
  }

  @Get('long')
  public long() {
    return 'x'.repeat(5000);
  }

  @Get('ip')
  public ip(@Ip() ip: string) {
    return ip;
  }
}

describe('configureApp', () => {
  let app: NestNodeApplication;
  let origin: string;

  const start = async (env: Record<string, string> = {}): Promise<void> => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    const module = await Test.createTestingModule({
      imports: [ConfigModule],
      controllers: [ThingsController],
    }).compile();
    app = module.createNestApplication<NestNodeApplication>(createAdapter(new ConfigService()), {
      logger: false,
    });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    origin = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  };
  const call = async (path: string, init?: RequestInit) => {
    const response = await fetch(`${origin}/api/v1${path}`, init);
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  const post = (body: string) =>
    call('/things', { method: 'POST', headers: { 'content-type': 'application/json' }, body });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await app.close();
  });

  it('should wrap successful responses', async () => {
    await start();
    expect(await call('/things?asc=title&page=2&take=5')).toMatchObject({
      status: 200,
      body: { error: 'Ok', data: { order: { title: 'ASC' }, skip: 5 } },
    });
    expect(await post('{"title":"a"}')).toMatchObject({
      status: 201,
      body: { error: 'Created', data: { title: 'a' } },
    });
  });

  it('should wrap errors', async () => {
    await start();
    expect(await call('/things/missing')).toMatchObject({
      status: 404,
      body: { error: 'Not Found', statusCode: 404, message: ['FILE_NOT_FOUND'] },
    });
    expect(await call('/nowhere')).toMatchObject({
      status: 404,
      body: { error: 'Not Found', statusCode: 404, message: [expect.any(String)] },
    });
    expect(await post('{"title":')).toMatchObject({
      status: 400,
      body: { error: 'Bad Request', statusCode: 400, message: [expect.any(String)] },
    });
  });

  it('should not explain an unexpected error', async () => {
    await start();
    const { status, body } = await call('/things/broken');
    expect({ status, body }).toEqual({
      status: 500,
      body: { statusCode: 500, message: 'Internal server error' },
    });
  });

  it('should reject unknown and convert mistyped fields', async () => {
    await start();
    expect(await post('{"title":"a","other":1}')).toMatchObject({
      status: 400,
      body: { error: 'Bad Request', message: ['property other should not exist'] },
    });
    expect((await post('{"title":123}')).body.data).toEqual({ title: '123' });
  });

  it('should accept JSON bodies up to 1 MiB', async () => {
    await start();
    const jsonOf = (bytes: number) => JSON.stringify({ title: 'x'.repeat(bytes - 12) });
    expect(jsonOf(1048576)).toHaveLength(1048576);

    expect((await post(jsonOf(1048575))).status).toBe(201);
    expect((await post(jsonOf(1048576))).status).toBe(201);
    expect(await post(jsonOf(1048577))).toMatchObject({
      status: 413,
      body: { statusCode: 413, message: ['request entity too large'] },
    });
  });

  it('should let the browser read the error for a body it refuses', async () => {
    await start({ CORS_ORIGIN: '["http://web.test"]' });
    const { status, headers } = await call('/things', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://web.test' },
      body: '{"title":',
    });
    expect(status).toBe(400);
    expect(headers.get('access-control-allow-origin')).toBe('http://web.test');
  });

  it('should keep idle connections open for longer than the load balancer does', async () => {
    await start();
    // Node tells clients how many seconds it waits. idle_timeout in infra/alb.tf is 120.
    const { headers } = await call('/things');
    expect(headers.get('keep-alive')).toBe('timeout=125');
  });

  it('should compress long responses', async () => {
    await start();
    const { headers, body } = await call('/things/long', {
      headers: { 'accept-encoding': 'gzip' },
    });
    expect(headers.get('content-encoding')).toBe('gzip');
    expect(body.data).toHaveLength(5000);
  });

  it('should send the security headers of the old app, without a content security policy', async () => {
    await start();
    const { headers } = await call('/things');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('x-powered-by')).toBeNull();
    expect(headers.get('content-security-policy')).toBeNull();
    // Pages on other origins show downloaded files in <img>, for example the web app locally.
    expect(headers.get('cross-origin-resource-policy')).toBeNull();
  });

  it('should allow the configured origins only', async () => {
    await start({ CORS_ORIGIN: '["http://web.test"]' });
    const allowed = await call('/things', { headers: { origin: 'http://web.test' } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://web.test');
    expect(allowed.headers.get('access-control-allow-credentials')).toBe('true');

    const other = await call('/things', { headers: { origin: 'http://other.test' } });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  it.each([
    ['0', '127.0.0.1'],
    ['1', '9.9.9.9'],
    ['2', '1.1.1.1'],
  ])('should find the client behind %s proxies', async (hops, ip) => {
    await start({ TRUST_PROXY_HOPS: hops });
    const headers = { 'x-forwarded-for': '6.6.6.6, 1.1.1.1, 9.9.9.9' };
    expect((await call('/things/ip', { headers })).body.data).toBe(ip);
  });

  it('should serve the API docs outside the prefix', async () => {
    await start({ SWAGGER_MODULE: 'true', APP_VERSION: '1.10' });
    expect((await fetch(`${origin}/api/docs`)).status).toBe(200);
    const document = await (await fetch(`${origin}/api/docs-json`)).json();
    expect(document.info).toMatchObject({ title: 'nnrt-boilerplate API', version: '1.10' });
    expect(Object.keys(document.paths)).toContain('/api/v1/things');
  });

  it.each(['false', ''])('should leave the docs out when SWAGGER_MODULE is %j', async (value) => {
    await start({ SWAGGER_MODULE: value });
    expect((await fetch(`${origin}/api/docs`)).status).toBe(404);
  });

  it.each([
    ['SWAGGER_MODULE', 'False'],
    ['SWAGGER_MODULE', 'no'],
    ['CORS_CREDENTIALS', 'False'],
    ['CORS_CREDENTIALS', 'no'],
  ])('should refuse to start with %s=%s', async (key, value) => {
    await expect(start({ [key]: value })).rejects.toThrow(`${key} must be true or false`);
  });

  it.each([
    ['production', 1],
    ['test', 0],
  ])('should close on SIGTERM only in production: %s', async (mode, added) => {
    const before = process.listenerCount('SIGTERM');
    await start({ NODE_ENV: mode });
    expect(process.listenerCount('SIGTERM') - before).toBe(added);
  });
});
