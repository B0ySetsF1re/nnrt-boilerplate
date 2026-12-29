import type { CallHandler, NestInterceptor } from '@nestjs/common';
import { of } from 'rxjs';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { type Response, TransformInterceptor } from './transform.interceptor.js';

const next: CallHandler = { handle: () => of('test') };
const context: any = {
  switchToHttp: vi.fn(() => ({
    getResponse: () => ({
      statusCode: 200,
    }),
  })),
};

describe('TransformInterceptor', () => {
  let interceptor: NestInterceptor;

  beforeAll(() => {
    interceptor = new TransformInterceptor();
  });

  it('should be defined', () => {
    expect(interceptor).toBeDefined();
  });

  it('should be return', async () => {
    const responseInterceptor = await interceptor.intercept(context, next);
    return responseInterceptor.subscribe({
      next: (value: Response<string>) => {
        expect(value).toEqual({ error: 'Ok', data: 'test' });
      },
    });
  });
});
