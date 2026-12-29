import 'server-only';

import type { ApiSuccess } from '@repo/contracts';
import { headers } from 'next/headers';

const TIMEOUT_MS = 3000;

class ApiStatusError extends Error {
  constructor(
    path: string,
    readonly status: number,
  ) {
    super(`The API answered ${status} for ${path}`);
  }
}

/** GET from the API for the current request. Returns the envelope's `data`. */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  // Read here, not when the app is built: one image runs in every environment.
  const apiUrl = process.env.API_URL?.replace(/\/+$/, '');
  if (!apiUrl) throw new Error('API_URL is not set');

  // The API limits requests per visitor, so it has to know who this one is for.
  const forwardedFor = (await headers()).get('x-forwarded-for');
  const requestHeaders = new Headers(init.headers);
  if (forwardedFor !== null) requestHeaders.set('x-forwarded-for', forwardedFor);

  // The time limit covers the body too, and a signal from the caller adds to it.
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const response = await fetch(`${apiUrl}/api/v1${path}`, {
    cache: 'no-store',
    ...init,
    headers: requestHeaders,
    signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
    // A redirect would pass the visitor's address on to whatever host it names.
    redirect: 'manual',
  });
  if (!response.ok) throw new ApiStatusError(path, response.status);

  const body = (await response.json()) as ApiSuccess<T> | null;
  if (typeof body !== 'object' || body === null || !('data' in body)) {
    throw new Error(`The API sent no data for ${path}`);
  }
  return body.data;
}

export async function getApiStatus(): Promise<'ok' | 'unavailable'> {
  try {
    await apiFetch('/status');
    return 'ok';
  } catch (error) {
    // Over the limit, but that is an answer: the API is there.
    if (error instanceof ApiStatusError && error.status === 429) return 'ok';
    console.error('The API status check failed:', error);
    return 'unavailable';
  }
}
