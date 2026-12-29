import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  INVALID_ROLE,
  TIMESTAMP,
  UUID,
  adminToken,
  api,
  expectError,
  expectInternalError,
  signUp,
  uniqueEmail,
  upload,
  userId,
} from './client.js';

const JWT = /^[\w-]+\.[\w-]+\.[\w-]+$/;

const newUser = (overrides: Record<string, unknown> = {}) => ({
  firstName: 'Ann',
  lastName: 'Lee',
  role: 'USER',
  email: uniqueEmail(),
  password: 'password1',
  ...overrides,
});

const signUpWith = (body: unknown) => api('/auth/signup', { method: 'POST', body });
const signIn = (body: unknown) => api('/auth/signin', { method: 'POST', body });
const patchProfile = (token: string | undefined, body: unknown) =>
  api('/auth/profile', { method: 'PATCH', token, body });

const MISSING_FIELDS = [
  'firstName must be shorter than or equal to 32 characters',
  'firstName must be longer than or equal to 1 characters',
  'lastName must be shorter than or equal to 32 characters',
  'lastName must be longer than or equal to 1 characters',
  'email must be an email',
  'password must be shorter than or equal to 64 characters',
  'password must be longer than or equal to 8 characters',
];

describe('POST /auth/signup', () => {
  it('creates a user and returns a token', async () => {
    const { status, body } = await signUpWith(newUser());

    expect(status).toBe(201);
    expect(body).toEqual({
      error: 'Created',
      data: { expiresIn: 0, token: expect.stringMatching(JWT), role: 'USER' },
    });
  });

  it('rejects an email that is already used', async () => {
    const { email } = await signUp();

    expectError(await signUpWith(newUser({ email })), 409, 'Conflict', 'USER_ALREADY_EXISTS');
  });

  it('treats emails that differ in case as different users', async () => {
    const { email } = await signUp();

    expect((await signUpWith(newUser({ email: email.toUpperCase() }))).status).toBe(201);
  });

  it('lists every problem in an empty body', async () => {
    expectError(await signUpWith({}), 400, 'Bad Request', INVALID_ROLE, ...MISSING_FIELDS);
  });

  it('reports a missing body like an empty one', async () => {
    expectError(await signUpWith(undefined), 400, 'Bad Request', INVALID_ROLE, ...MISSING_FIELDS);
  });

  it('rejects invalid values', async () => {
    const response = await signUpWith({
      firstName: '',
      lastName: 'x'.repeat(33),
      role: 'BOSS',
      email: 'nope',
      password: 'short',
    });

    expectError(
      response,
      400,
      'Bad Request',
      INVALID_ROLE,
      'firstName must be longer than or equal to 1 characters',
      'lastName must be shorter than or equal to 32 characters',
      'email must be an email',
      'password must be longer than or equal to 8 characters',
    );
  });

  it('rejects a password over 64 characters', async () => {
    expectError(
      await signUpWith(newUser({ password: 'x'.repeat(65) })),
      400,
      'Bad Request',
      'password must be shorter than or equal to 64 characters',
    );
  });

  it('refuses the ADMIN role', async () => {
    expectError(await signUpWith(newUser({ role: 'ADMIN' })), 400, 'Bad Request', INVALID_ROLE);
  });

  it('requires a role', async () => {
    expectError(await signUpWith(newUser({ role: undefined })), 400, 'Bad Request', INVALID_ROLE);
  });

  it('rejects an unknown field', async () => {
    expectError(
      await signUpWith(newUser({ nick: 'x' })),
      400,
      'Bad Request',
      'property nick should not exist',
    );
  });

  it('converts a number to a string', async () => {
    const response = await signUpWith(newUser({ firstName: 123 }));
    expect(response.status).toBe(201);

    const profile = await api('/auth/profile', { token: response.body.data.token });
    expect(profile.body.data.firstName).toBe('123');
  });

  it('rejects malformed JSON', async () => {
    // The wording comes from the JSON parser.
    expectError(await signUpWith('{bad'), 400, 'Bad Request', expect.any(String));
  });
});

describe('POST /auth/signin', () => {
  it('returns a token', async () => {
    const { email, password } = await signUp();

    const { status, body } = await signIn({ email, password });

    expect(status).toBe(201);
    expect(body).toEqual({
      error: 'Created',
      data: { expiresIn: 0, token: expect.stringMatching(JWT), role: 'USER' },
    });
  });

  it('returns the ADMIN role for the sample admin', async () => {
    const { status, body } = await signIn({ email: 'example@e.mail', password: 'password' });

    expect(status).toBe(201);
    expect(body.data.role).toBe('ADMIN');
  });

  it('rejects a wrong password', async () => {
    const { email } = await signUp();

    expectError(
      await signIn({ email, password: 'wrong-password' }),
      401,
      'Unauthorized',
      'AUTH_INCORRECT_CREDENTIALS',
    );
  });

  it('answers an unknown email like a wrong password', async () => {
    expectError(
      await signIn({ email: uniqueEmail(), password: 'password1' }),
      401,
      'Unauthorized',
      'AUTH_INCORRECT_CREDENTIALS',
    );
  });

  it('compares emails case-sensitively', async () => {
    const { email, password } = await signUp({ email: `a${uniqueEmail()}` });

    expectError(
      await signIn({ email: email.toUpperCase(), password }),
      401,
      'Unauthorized',
      'AUTH_INCORRECT_CREDENTIALS',
    );
  });

  it('rejects an empty body', async () => {
    expectError(
      await signIn({}),
      400,
      'Bad Request',
      'email must be an email',
      'password must be shorter than or equal to 64 characters',
      'password must be longer than or equal to 8 characters',
    );
  });

  it('rejects an unknown field', async () => {
    const { email, password } = await signUp();

    expectError(
      await signIn({ email, password, role: 'USER' }),
      400,
      'Bad Request',
      'property role should not exist',
    );
  });
});

describe('GET /auth/profile', () => {
  it('returns the signed-in user', async () => {
    const { token, email } = await signUp();

    const { status, body } = await api('/auth/profile', { token });

    expect(status).toBe(200);
    expect(body).toEqual({
      error: 'Ok',
      data: {
        id: expect.stringMatching(UUID),
        role: 'USER',
        firstName: 'Ann',
        lastName: 'Lee',
        email,
        createdAt: expect.stringMatching(TIMESTAMP),
        updatedAt: expect.stringMatching(TIMESTAMP),
        cover: null,
      },
    });
  });

  it('returns only the selected columns', async () => {
    const { token, email } = await signUp();

    const several = await api('/auth/profile?select=id&select=email', { token });
    expect(several.status).toBe(200);
    expect(several.body).toEqual({
      error: 'Ok',
      data: { id: expect.stringMatching(UUID), email },
    });

    const one = await api('/auth/profile?select=email', { token });
    expect(one.status).toBe(200);
    expect(one.body).toEqual({ error: 'Ok', data: { email } });
  });

  it('leaves out ppid even when it is selected', async () => {
    const { token } = await signUp();

    const { status, body } = await api('/auth/profile?select=id&select=ppid', { token });

    expect(status).toBe(200);
    expect(body.data).toEqual({ id: expect.stringMatching(UUID) });
  });

  it('answers 500 for an unknown column', async () => {
    const { token } = await signUp();

    expectInternalError(await api('/auth/profile?select=nope', { token }));
  });

  it('rejects an empty column name', async () => {
    const { token } = await signUp();

    expectError(
      await api('/auth/profile?select=', { token }),
      400,
      'Bad Request',
      'each value in select should not be empty',
    );
  });

  it('leaves out cover with eager=false', async () => {
    const { token } = await signUp();

    const { status, body } = await api('/auth/profile?eager=false', { token });

    expect(status).toBe(200);
    expect(Object.keys(body.data).sort()).toEqual(
      ['id', 'role', 'firstName', 'lastName', 'email', 'createdAt', 'updatedAt'].sort(),
    );
  });

  it('rejects an eager value that is not a boolean', async () => {
    const { token } = await signUp();

    expectError(
      await api('/auth/profile?eager=x', { token }),
      400,
      'Bad Request',
      'eager must be a boolean string',
    );
  });

  it('accepts a cache time and rejects a negative one', async () => {
    const { token } = await signUp();

    expect((await api('/auth/profile?cache=1000', { token })).status).toBe(200);
    expectError(
      await api('/auth/profile?cache=-1', { token }),
      400,
      'Bad Request',
      'cache must not be less than 0',
    );
  });

  it('rejects an unknown query parameter', async () => {
    const { token } = await signUp();

    expectError(
      await api('/auth/profile?foo=1', { token }),
      400,
      'Bad Request',
      'property foo should not exist',
    );
  });

  it('shows an uploaded file as cover without it being set', async () => {
    const { token } = await signUp();
    const { id } = await upload(token);

    const { body } = await api('/auth/profile', { token });

    // The host comes from the server's CDN setting.
    expect(body.data.cover).toMatch(new RegExp(`^https?://[^/]+/api/v1/files/download/${id}$`));
  });

  it('returns the sample admin with a cover that can be downloaded', async () => {
    const { body } = await api('/auth/profile', { token: await adminToken() });

    expect(body.data).toEqual({
      id: '067f2f3e-b936-4029-93d6-b2f58ae4f489',
      role: 'ADMIN',
      firstName: 'John',
      lastName: 'Doe',
      email: 'example@e.mail',
      createdAt: expect.stringMatching(TIMESTAMP),
      updatedAt: expect.stringMatching(TIMESTAMP),
      cover: expect.stringMatching(/\/files\/download\/f904dcfd-7b1b-4abf-a900-e6ef0d2e44b9$/),
    });

    const file = await api('/files/download/f904dcfd-7b1b-4abf-a900-e6ef0d2e44b9');
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('image/jpeg');
    expect(file.body).toHaveLength(36161);
  });
});

describe('PATCH /auth/profile', () => {
  it('updates the given fields and returns the whole user', async () => {
    const { token, email } = await signUp();

    const { status, body } = await patchProfile(token, { firstName: 'Bob' });

    expect(status).toBe(200);
    expect(body).toEqual({
      error: 'Ok',
      data: {
        id: expect.stringMatching(UUID),
        role: 'USER',
        firstName: 'Bob',
        lastName: 'Lee',
        email,
        createdAt: expect.stringMatching(TIMESTAMP),
        updatedAt: expect.stringMatching(TIMESTAMP),
        cover: null,
      },
    });
    expect((await api('/auth/profile', { token })).body.data).toEqual(body.data);
  });

  it('changes nothing for an empty body', async () => {
    const { token } = await signUp();
    const before = await api('/auth/profile', { token });

    const { status, body } = await patchProfile(token, {});

    expect(status).toBe(200);
    expect(body.data).toEqual(before.body.data);
  });

  it('keeps the token valid after an email change', async () => {
    const { token, password } = await signUp();
    const email = uniqueEmail();

    expect((await patchProfile(token, { email })).body.data.email).toBe(email);

    expect((await api('/auth/profile', { token })).status).toBe(200);
    expect((await signIn({ email, password })).status).toBe(201);
  });

  it('rejects an email that another user has', async () => {
    const other = await signUp();
    const { token } = await signUp();

    expectError(
      await patchProfile(token, { email: other.email }),
      409,
      'Conflict',
      'USER_ALREADY_EXISTS',
    );
  });

  it('answers a null name with the conflict error', async () => {
    const { token } = await signUp();

    expectError(
      await patchProfile(token, { firstName: null }),
      409,
      'Conflict',
      'USER_ALREADY_EXISTS',
    );
  });

  it('does not let users change their role', async () => {
    const { token } = await signUp();

    expectError(
      await patchProfile(token, { role: 'ADMIN' }),
      400,
      'Bad Request',
      'property role should not exist',
    );
  });

  it('rejects unknown and invalid fields', async () => {
    const { token } = await signUp();

    expectError(
      await patchProfile(token, { nick: 'x', firstName: '', email: 'x', password: '1' }),
      400,
      'Bad Request',
      'property nick should not exist',
      'firstName must be longer than or equal to 1 characters',
      'email must be an email',
      'password must be longer than or equal to 8 characters',
    );
  });

  it('rejects a cover that is not a file id', async () => {
    const { token } = await signUp();

    expectError(
      await patchProfile(token, { cover: { id: 'x' } }),
      400,
      'Bad Request',
      'cover.id must be a UUID',
    );
    expectError(
      await patchProfile(token, { cover: { id: randomUUID(), title: 'x' } }),
      400,
      'Bad Request',
      'cover.property title should not exist',
    );
  });

  it('ignores a null cover', async () => {
    const { token } = await signUp();

    const { status, body } = await patchProfile(token, { cover: null });

    expect(status).toBe(200);
    expect(body.data.cover).toBeNull();
  });

  it('signs out existing tokens when the password changes', async () => {
    const { token, email, password } = await signUp();

    expect((await patchProfile(token, { password: 'password2' })).status).toBe(200);

    expectError(await api('/auth/profile', { token }), 401, 'Unauthorized', 'AUTH_UNAUTHORIZED');
    expectError(
      await signIn({ email, password }),
      401,
      'Unauthorized',
      'AUTH_INCORRECT_CREDENTIALS',
    );
    const { status, body } = await signIn({ email, password: 'password2' });
    expect(status).toBe(201);
    expect((await api('/auth/profile', { token: body.data.token })).status).toBe(200);
  });

  it('signs out existing tokens even when the new password is the same', async () => {
    const { token, password } = await signUp();

    expect((await patchProfile(token, { password })).status).toBe(200);

    expectError(await api('/auth/profile', { token }), 401, 'Unauthorized', 'AUTH_UNAUTHORIZED');
  });
});

describe('DELETE /auth/profile', () => {
  it('deletes the user and returns it without id and cover', async () => {
    const { token, email, password } = await signUp();

    const { status, body } = await api('/auth/profile', { method: 'DELETE', token });

    expect(status).toBe(200);
    expect(body).toEqual({
      error: 'Ok',
      data: {
        role: 'USER',
        firstName: 'Ann',
        lastName: 'Lee',
        email,
        createdAt: expect.stringMatching(TIMESTAMP),
        updatedAt: expect.stringMatching(TIMESTAMP),
      },
    });
    expectError(await api('/auth/profile', { token }), 401, 'Unauthorized', 'AUTH_UNAUTHORIZED');
    expectError(
      await signIn({ email, password }),
      401,
      'Unauthorized',
      'AUTH_INCORRECT_CREDENTIALS',
    );
  });

  it("deletes the user's files too", async () => {
    const { token } = await signUp();
    const { id } = await upload(token);
    expect((await api(`/files/download/${id}`)).status).toBe(200);

    expect((await api('/auth/profile', { method: 'DELETE', token })).status).toBe(200);

    expectError(await api(`/files/download/${id}`), 404, 'Not Found', 'FILE_NOT_FOUND');
  });
});

describe('profile without a valid token', () => {
  it.each(['GET', 'PATCH', 'DELETE'])('%s answers 401 without a token', async (method) => {
    expectError(await api('/auth/profile', { method }), 401, 'Unauthorized', 'AUTH_INVALID_TOKEN');
  });

  it('rejects a malformed token', async () => {
    expectError(
      await api('/auth/profile', { token: 'abc' }),
      401,
      'Unauthorized',
      'AUTH_INVALID_TOKEN',
    );
  });

  it('rejects a token with a changed signature', async () => {
    const { token } = await signUp();
    const [header, payload] = token.split('.');

    expectError(
      await api('/auth/profile', { token: `${header}.${payload}.${'A'.repeat(43)}` }),
      401,
      'Unauthorized',
      'AUTH_INVALID_TOKEN',
    );
  });

  it('rejects another authorization scheme', async () => {
    expectError(
      await api('/auth/profile', { headers: { authorization: 'Basic abc' } }),
      401,
      'Unauthorized',
      'AUTH_INVALID_TOKEN',
    );
  });

  it('checks the token before the body', async () => {
    expectError(
      await patchProfile(undefined, { nick: 'x' }),
      401,
      'Unauthorized',
      'AUTH_INVALID_TOKEN',
    );
  });

  it('rejects the token of a user an admin deleted', async () => {
    const { token } = await signUp();
    const id = await userId(token);
    await api(`/users/${id}`, { method: 'DELETE', token: await adminToken() });

    expectError(await api('/auth/profile', { token }), 401, 'Unauthorized', 'AUTH_UNAUTHORIZED');
  });
});
