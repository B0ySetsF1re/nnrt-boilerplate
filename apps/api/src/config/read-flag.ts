import type { ConfigService } from './config.service.js';

/**
 * Reads an on/off variable that is off by default. Anything but true and false is an error, since
 * `TRUE` or `yes` would otherwise be a string and the setting would silently do the wrong thing.
 */
export function readFlag(config: ConfigService, key: string): boolean {
  const value = config.get<unknown>(key, false);
  if (typeof value !== 'boolean') throw new TypeError(`${key} must be true or false, not ${value}`);
  return value;
}
