import { Writable } from 'node:stream';

import type { NodeResponse } from '@nestjs/platform-node';
import { expect } from 'vitest';

/** A response that expects `mimetype` and keeps what is sent in `body`. */
export function createRepMock(mimetype?: string): NodeResponse & { readonly body: Buffer } {
  const chunks: Buffer[] = [];
  const response = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk);
      callback();
    },
  });
  return Object.defineProperties(response, {
    type: {
      value(data: string) {
        expect(data).toEqual(mimetype);
        return this;
      },
    },
    // There is no connection that could stall.
    setTimeout: { value: () => response },
    body: { get: () => Buffer.concat(chunks) },
  }) as any;
}
