import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type RunningApi, startApi } from './setup/api.js';

describe('API docs', () => {
  let api: RunningApi;
  let document: any;

  beforeAll(async () => {
    api = await startApi({ SWAGGER_MODULE: 'true' });
    document = await (await fetch(`${api.origin}/api/docs-json`)).json();
  });

  afterAll(() => api?.stop());

  it('should be at /api/docs, not at /', async () => {
    const page = await fetch(`${api.origin}/api/docs`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('swagger-ui');
    expect((await fetch(`${api.origin}/`)).status).toBe(404);
  });

  // From here on: what the Swagger plugin finds in the types while the app is built.
  it('should mark every query parameter as optional', () => {
    const query = Object.entries<any>(document.paths).flatMap(([path, methods]) =>
      Object.entries<any>(methods).flatMap(([method, { parameters = [] }]) =>
        parameters
          .filter((parameter) => parameter.in === 'query')
          .map(({ name, required }) => ({ name: `${method} ${path} ${name}`, required })),
      ),
    );

    expect(query.length).toBeGreaterThan(10);
    expect(query.filter(({ required }) => required)).toEqual([]);
  });

  it('should describe the answers', () => {
    const answerOf = (path: string, method: string, code: string) =>
      document.paths[path][method].responses[code].content['application/json'].schema;

    expect(answerOf('/api/v1/files', 'post', '201')).toEqual({
      $ref: '#/components/schemas/FileEntity',
    });
    expect(answerOf('/api/v1/users', 'get', '200')).toEqual({
      $ref: '#/components/schemas/PaginationUsersDto',
    });
  });
});
