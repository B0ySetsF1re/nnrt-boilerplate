import { startApi } from './api.js';

/**
 * Starts an API for the recorded suite, unless API_BASE_URL names one that is running already.
 * Workers are created after this and get a copy of the environment.
 */
export default async function setup(): Promise<(() => Promise<void>) | undefined> {
  if (process.env.API_BASE_URL) return undefined;

  // The suite sends far more requests than one client may.
  const { origin, stop } = await startApi({ THROTTLE_LIMIT: '100000' });
  process.env.API_BASE_URL = `${origin}/api/v1`;
  return stop;
}
