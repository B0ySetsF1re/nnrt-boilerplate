/**
 * How many proxies in front of the API to trust, as the adapter's `trustProxy` option.
 * The adapter ignores a plain number: it would trust no proxy at all.
 * @param hops Proxies between the client and the API. Hop 0 is the one that connects to us
 */
export function trustProxyHops(hops: number): false | ((address: string, hop: number) => boolean) {
  if (!Number.isInteger(hops) || hops < 0) {
    throw new TypeError(`TRUST_PROXY_HOPS must be a whole number, 0 or more, not ${hops}`);
  }
  return hops > 0 && ((_address, hop) => hop < hops);
}
