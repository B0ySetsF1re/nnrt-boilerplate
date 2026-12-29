import { Logger, NotFoundException } from '@nestjs/common';
import { ErrorTypeEnum } from '@repo/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { StorageEngine } from './storage.engine.js';
import type { StorageService } from './storage.service.js';

describe('StorageEngine', () => {
  afterEach(() => vi.restoreAllMocks());

  it('should log a file it cannot remove and go on', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const deleteOne = () => Promise.reject(new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND));
    const engine = new StorageEngine({ deleteOne } as any as StorageService);

    const result = await new Promise((resolve) =>
      engine._removeFile(undefined, { uploaded: { filename: 'key' } } as any, resolve),
    );

    expect(result).toBeNull();
    expect(error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('key'));
  });
});
