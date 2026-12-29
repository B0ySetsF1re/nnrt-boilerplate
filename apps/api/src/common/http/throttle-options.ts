import { type ThrottlerOptions, seconds } from '@nestjs/throttler';

import type { ConfigService } from '../../config/index.js';

/**
 * Reads the rate limit. A value that can't be one stops the start: the throttler would either not
 * limit anything or fail on every request, and neither shows in `status/live`.
 *
 * The values are read as text, since `get` would make a number, a flag or null of them first.
 */
export function throttleOptions(config: ConfigService): ThrottlerOptions {
  const [ttl, limit] = ['THROTTLE_TTL', 'THROTTLE_LIMIT'].map((key) => config.getString(key));

  if (!(Number.isFinite(Number(ttl)) && Number(ttl) > 0)) {
    throw new TypeError(`THROTTLE_TTL must be a number of seconds above 0, not "${ttl}"`);
  }
  if (!(Number.isInteger(Number(limit)) && Number(limit) >= 1)) {
    throw new TypeError(`THROTTLE_LIMIT must be a whole number, 1 or more, not "${limit}"`);
  }

  return {
    ttl: seconds(Number(ttl)),
    limit: Number(limit),
    // As in the old app: a refused request doesn't make the client wait any longer.
    blockDuration: 0,
  };
}
