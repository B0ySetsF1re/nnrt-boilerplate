import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { expect } from 'vitest';

export interface ApiInit {
  method?: string;
  /** Sent as JSON. A string is sent as it is, so a test can send malformed JSON. */
  body?: unknown;
  form?: FormData;
  token?: string;
  headers?: Record<string, string>;
}

export interface ApiResponse {
  status: number;
  headers: Headers;
  /** Parsed JSON, or a Buffer for any other content type. */
  body: any;
}

export interface SignUpOverrides {
  firstName?: string;
  lastName?: string;
  email?: string;
  password?: string;
}

/** Path is relative to API_BASE_URL, for example `/auth/profile`. */
export async function api(path: string, init: ApiInit = {}): Promise<ApiResponse> {
  const headers = new Headers(init.headers);
  if (init.token !== undefined) headers.set('authorization', `Bearer ${init.token}`);

  let payload: FormData | string | undefined = init.form;
  if (init.body !== undefined) {
    payload = typeof init.body === 'string' ? init.body : JSON.stringify(init.body);
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
  }

  const response = await fetch(`${process.env.API_BASE_URL}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: payload,
  });
  const isJson = response.headers.get('content-type')?.includes('application/json');

  return {
    status: response.status,
    headers: response.headers,
    body: isJson ? await response.json() : Buffer.from(await response.arrayBuffer()),
  };
}

export const uniqueEmail = (): string => `${randomUUID()}@e.mail`;

export async function signUp(
  overrides: SignUpOverrides = {},
): Promise<{ token: string; email: string; password: string }> {
  const user = {
    firstName: 'Ann',
    lastName: 'Lee',
    email: uniqueEmail(),
    password: 'password1',
    ...overrides,
  };
  const { status, body } = await api('/auth/signup', {
    method: 'POST',
    body: { ...user, role: 'USER' },
  });
  if (status !== 201) throw new Error(`Sign-up failed: ${status} ${JSON.stringify(body)}`);
  return { token: body.data.token, email: user.email, password: user.password };
}

/** Signs in as the sample admin that every local and test database starts with. */
export async function adminToken(): Promise<string> {
  const { status, body } = await api('/auth/signin', {
    method: 'POST',
    body: { email: 'example@e.mail', password: 'password' },
  });
  if (status !== 201) throw new Error(`Admin sign-in failed: ${status} ${JSON.stringify(body)}`);
  return body.data.token;
}

/** The signed-in user's own id. Sign-up doesn't return it. */
export async function userId(token: string): Promise<string> {
  return (await api('/auth/profile', { token })).body.data.id;
}

export const fixture = (name: 'small.png' | 'small.jpg'): Buffer<ArrayBuffer> =>
  readFileSync(new URL(`../fixtures/${name}`, import.meta.url));

export interface UploadPart {
  content?: Uint8Array<ArrayBuffer>;
  type?: string;
  title?: string;
  field?: string;
}

/** A multipart form with one file. By default the 40x30 PNG fixture in the `file` field. */
export function fileForm({
  content = fixture('small.png'),
  type = 'image/png',
  title = 'small.png',
  field = 'file',
}: UploadPart = {}): FormData {
  const form = new FormData();
  form.append(field, new Blob([content], { type }), title);
  return form;
}

export async function upload(token: string, part?: UploadPart): Promise<any> {
  const { status, body } = await api('/files', { method: 'POST', token, form: fileForm(part) });
  if (status !== 201) throw new Error(`Upload failed: ${status} ${JSON.stringify(body)}`);
  return body.data;
}

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** ISO 8601 in UTC with milliseconds, as JSON.stringify writes a Date. */
export const TIMESTAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

/** Checks the whole error response. The order of several messages isn't part of the contract. */
export function expectError(
  { status, body }: ApiResponse,
  statusCode: number,
  error: string,
  ...messages: unknown[]
): void {
  expect({ status, body }).toEqual({
    status: statusCode,
    body: { error, statusCode, message: expect.any(Array) },
  });
  expect(body.message).toHaveLength(messages.length);
  expect(body.message).toEqual(expect.arrayContaining(messages));
}

/** Errors the app doesn't raise itself have no `error` key and a plain string message. */
export function expectInternalError({ status, body }: ApiResponse): void {
  expect({ status, body }).toEqual({
    status: 500,
    body: { statusCode: 500, message: 'Internal server error' },
  });
}

/** The validator's wording for enums changes between versions, so only the field is checked. */
export const INVALID_ROLE = expect.stringMatching(/^role must be /);
