import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfigService } from '../../config/index.js';

import { throttleOptions } from './throttle-options.js';

describe('throttleOptions', () => {
  const read = () => throttleOptions(new ConfigService());

  beforeEach(() => {
    vi.stubEnv('THROTTLE_TTL', '60');
    vi.stubEnv('THROTTLE_LIMIT', '100');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('should read the time in seconds', () => {
    expect(read()).toEqual({ ttl: 60_000, limit: 100, blockDuration: 0 });
  });

  it('should accept part of a second and the smallest limit', () => {
    vi.stubEnv('THROTTLE_TTL', '0.5');
    vi.stubEnv('THROTTLE_LIMIT', '1');
    expect(read()).toMatchObject({ ttl: 500, limit: 1 });
  });

  const never = ['0', '-1', 'null', 'true', ' ', 'abc', '60s', '[60]', 'NaN', 'Infinity'];

  it.each(never)('should refuse THROTTLE_TTL=%j', (value) => {
    vi.stubEnv('THROTTLE_TTL', value);
    expect(read).toThrow(`THROTTLE_TTL must be a number of seconds above 0, not "${value}"`);
  });

  it.each([...never, '1.5'])('should refuse THROTTLE_LIMIT=%j', (value) => {
    vi.stubEnv('THROTTLE_LIMIT', value);
    expect(read).toThrow(`THROTTLE_LIMIT must be a whole number, 1 or more, not "${value}"`);
  });

  it.each(['THROTTLE_TTL', 'THROTTLE_LIMIT'])('should refuse a missing %s', (key) => {
    vi.stubEnv(key, '');
    expect(read).toThrow(`The ${key} cannot be undefined`);
  });
});
