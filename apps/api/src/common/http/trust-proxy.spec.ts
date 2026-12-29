import { describe, expect, it } from 'vitest';

import { trustProxyHops } from './trust-proxy.js';

describe('trustProxyHops', () => {
  it('should trust no proxy for 0', () => {
    expect(trustProxyHops(0)).toBe(false);
  });

  it('should trust exactly the given number of hops', () => {
    expect([0, 1, 2].map((hop) => (trustProxyHops(2) as any)('10.0.0.1', hop))).toEqual([
      true,
      true,
      false,
    ]);
  });

  it.each([-1, 1.5, NaN, 'two' as any, true as any])('should reject %s', (hops) => {
    expect(() => trustProxyHops(hops)).toThrow(/TRUST_PROXY_HOPS/);
  });
});
