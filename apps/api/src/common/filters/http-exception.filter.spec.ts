import { NotFoundException } from '@nestjs/common';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { HttpExceptionFilter } from './http-exception.filter.js';

describe('HttpExceptionFilter', () => {
  let filter: HttpExceptionFilter;

  const exception = new NotFoundException();
  const context: any = {
    switchToHttp: vi.fn(() => ({
      getResponse: () => ({
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        status: function (code: number) {
          return this;
        },
        send: function (data: any) {
          return data;
        },
      }),
    })),
  };

  beforeAll(() => {
    filter = new HttpExceptionFilter();
  });

  it('should be defined', () => {
    expect(filter).toBeDefined();
  });

  it('should return an error in specified format', () => {
    const { message, statusCode, error } = exception.getResponse() as Record<string, any>;
    const received = filter.catch(exception, context);
    expect(received).toEqual({ error, statusCode, message: [].concat(message) });
  });
});
