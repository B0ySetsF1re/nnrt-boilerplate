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

const USER_KEYS = [
  'id',
  'role',
  'firstName',
  'lastName',
  'email',
  'createdAt',
  'updatedAt',
  'cover',
].sort();

const newUser = (overrides: Record<string, unknown> = {}) => ({
  firstName: 'Cat',
  lastName: 'Doe',
  role: 'USER',
  email: uniqueEmail(),
  password: 'password1',
  ...overrides,
});

const createUser = (token: string | undefined, body: unknown) =>
  api('/users', { method: 'POST', token, body });

const keysOf = (value: object) => Object.keys(value).sort();

/** Creates Ada, Bea and Cyd with a last name nobody else has, so a test can list only them. */
async function createPeople(token: string) {
  const tag = randomUUID().slice(0, 8);
  const people: any[] = [];
  for (const [firstName, suffix] of [
    ['Ada', 'C'],
    ['Bea', 'A'],
    ['Cyd', 'B'],
  ]) {
    const response = await createUser(token, newUser({ firstName, lastName: tag + suffix }));
    expect(response.status).toBe(201);
    people.push(response.body.data);
  }
  const list = (query = '') => api(`/users?fullName=${tag}${query}`, { token });
  return { tag, people, list };
}

const firstNames = (body: any) => body.data.result.map((user: any) => user.firstName);

describe('users as admin', () => {
  it('creates a user', async () => {
    const user = newUser();

    const { status, body } = await createUser(await adminToken(), user);

    expect(status).toBe(201);
    expect(body).toEqual({
      error: 'Created',
      data: {
        id: expect.stringMatching(UUID),
        role: 'USER',
        firstName: 'Cat',
        lastName: 'Doe',
        email: user.email,
        createdAt: expect.stringMatching(TIMESTAMP),
        updatedAt: expect.stringMatching(TIMESTAMP),
        cover: null,
      },
    });
  });

  it('creates another admin, who can sign in and use admin routes', async () => {
    const admin = newUser({ role: 'ADMIN' });
    const created = await createUser(await adminToken(), admin);
    expect(created.status).toBe(201);
    expect(created.body.data.role).toBe('ADMIN');

    const { body } = await api('/auth/signin', {
      method: 'POST',
      body: { email: admin.email, password: admin.password },
    });

    expect(body.data.role).toBe('ADMIN');
    expect((await api('/users?take=1', { token: body.data.token })).status).toBe(200);
  });

  it('rejects a duplicate email', async () => {
    const { email } = await signUp();

    expectError(
      await createUser(await adminToken(), newUser({ email })),
      409,
      'Conflict',
      'USER_ALREADY_EXISTS',
    );
  });

  it('rejects invalid and unknown fields on create', async () => {
    const token = await adminToken();

    expectError(
      await createUser(token, newUser({ role: 'BOSS', email: 'nope' })),
      400,
      'Bad Request',
      INVALID_ROLE,
      'email must be an email',
    );
    expectError(
      await createUser(token, newUser({ cover: { id: randomUUID() } })),
      400,
      'Bad Request',
      'property cover should not exist',
    );
  });

  it('reads one user', async () => {
    const token = await adminToken();
    const created = await createUser(token, newUser());

    const { status, body } = await api(`/users/${created.body.data.id}`, { token });

    expect(status).toBe(200);
    expect(body).toEqual({ error: 'Ok', data: created.body.data });
  });

  it('updates a user, role included', async () => {
    const token = await adminToken();
    const created = await createUser(token, newUser());
    const { id } = created.body.data;

    const { status, body } = await api(`/users/${id}`, {
      method: 'PATCH',
      token,
      body: { firstName: 'Dan', role: 'ADMIN' },
    });

    expect(status).toBe(200);
    expect(body).toEqual({
      error: 'Ok',
      data: {
        ...created.body.data,
        firstName: 'Dan',
        role: 'ADMIN',
        updatedAt: expect.stringMatching(TIMESTAMP),
      },
    });
    expect((await api(`/users/${id}`, { token })).body.data).toEqual(body.data);
  });

  it('applies a role change to tokens already given out', async () => {
    const token = await adminToken();
    const user = await signUp();
    const id = await userId(user.token);
    const setRole = (role: string) =>
      api(`/users/${id}`, { method: 'PATCH', token, body: { role } });

    await setRole('ADMIN');
    expect((await api('/users?take=1', { token: user.token })).status).toBe(200);

    await setRole('USER');
    expect((await api('/users?take=1', { token: user.token })).status).toBe(403);
  });

  it('signs a user out by changing their password', async () => {
    const user = await signUp();
    const id = await userId(user.token);

    const { status } = await api(`/users/${id}`, {
      method: 'PATCH',
      token: await adminToken(),
      body: { password: 'password2' },
    });

    expect(status).toBe(200);
    expectError(
      await api('/auth/profile', { token: user.token }),
      401,
      'Unauthorized',
      'AUTH_UNAUTHORIZED',
    );
  });

  it('rejects a taken email, invalid values and unknown fields on update', async () => {
    const token = await adminToken();
    const other = await signUp();
    const { id } = (await createUser(token, newUser())).body.data;
    const patch = (body: unknown) => api(`/users/${id}`, { method: 'PATCH', token, body });

    expectError(await patch({ email: other.email }), 409, 'Conflict', 'USER_ALREADY_EXISTS');
    expectError(
      await patch({ role: 'BOSS', nick: 'x' }),
      400,
      'Bad Request',
      INVALID_ROLE,
      'property nick should not exist',
    );
  });

  it('deletes a user and returns it without id and cover', async () => {
    const token = await adminToken();
    const user = newUser();
    const { id } = (await createUser(token, user)).body.data;

    const { status, body } = await api(`/users/${id}`, { method: 'DELETE', token });

    expect(status).toBe(200);
    expect(body).toEqual({
      error: 'Ok',
      data: {
        role: 'USER',
        firstName: 'Cat',
        lastName: 'Doe',
        email: user.email,
        createdAt: expect.stringMatching(TIMESTAMP),
        updatedAt: expect.stringMatching(TIMESTAMP),
      },
    });
    expectError(await api(`/users/${id}`, { token }), 404, 'Not Found', 'USER_NOT_FOUND');
  });

  it.each([
    ['GET', undefined],
    ['PATCH', { firstName: 'Dan' }],
    ['DELETE', undefined],
  ])('%s answers 404 for an unknown id and 400 for a bad one', async (method, body) => {
    const token = await adminToken();

    expectError(
      await api(`/users/${randomUUID()}`, { method, token, body }),
      404,
      'Not Found',
      'USER_NOT_FOUND',
    );
    expectError(
      await api('/users/nope', { method, token, body }),
      400,
      'Bad Request',
      'id must be a UUID',
    );
  });
});

describe('GET /users/:id query', () => {
  it('returns only the selected columns', async () => {
    const { token } = await signUp();
    const id = await userId(token);

    const { status, body } = await api(`/users/${id}?select=id&select=firstName`, { token });

    expect(status).toBe(200);
    expect(body).toEqual({ error: 'Ok', data: { id, firstName: 'Ann' } });
  });

  it('answers 500 for an unknown column', async () => {
    const { token } = await signUp();
    const id = await userId(token);

    expectInternalError(await api(`/users/${id}?select=nope`, { token }));
  });

  it('leaves out cover with eager=false', async () => {
    const { token } = await signUp();
    const id = await userId(token);

    const { status, body } = await api(`/users/${id}?eager=false`, { token });

    expect(status).toBe(200);
    expect(keysOf(body.data)).toEqual(USER_KEYS.filter((key) => key !== 'cover'));
  });

  it('rejects an unknown query parameter', async () => {
    const { token } = await signUp();
    const id = await userId(token);

    expectError(
      await api(`/users/${id}?foo=1`, { token }),
      400,
      'Bad Request',
      'property foo should not exist',
    );
  });
});

describe('GET /users as admin', () => {
  it('lists full users with a total', async () => {
    const { people, list } = await createPeople(await adminToken());

    const { status, body } = await list('&asc=firstName');

    expect(status).toBe(200);
    expect(body).toEqual({ error: 'Ok', data: { result: people, total: 3 } });
    expect(keysOf(body.data.result[0])).toEqual(USER_KEYS);
  });

  it('works without any parameter', async () => {
    const { status, body } = await api('/users', { token: await adminToken() });

    expect(status).toBe(200);
    expect(keysOf(body)).toEqual(['data', 'error']);
    expect(keysOf(body.data)).toEqual(['result', 'total']);
    expect(body.data.result.length).toBeGreaterThan(0);
    expect(body.data.result.length).toBeLessThanOrEqual(50);
  });

  it('matches fullName anywhere in the full name, ignoring case', async () => {
    const token = await adminToken();
    const { tag, list } = await createPeople(token);

    expect((await api(`/users?fullName=${tag.toUpperCase()}`, { token })).body.data.total).toBe(3);
    const one = await api(`/users?fullName=ada%20${tag}`, { token });
    expect(firstNames(one.body)).toEqual(['Ada']);

    const none = await list('zzz');
    expect(none.status).toBe(200);
    expect(none.body).toEqual({ error: 'Ok', data: { result: [], total: 0 } });
  });

  it('limits fullName to between 1 and 65 characters', async () => {
    const token = await adminToken();
    const search = (fullName: string) => api(`/users?fullName=${fullName}`, { token });

    expectError(
      await search(''),
      400,
      'Bad Request',
      'fullName must be longer than or equal to 1 characters',
    );
    expect((await search('x'.repeat(65))).status).toBe(200);
    expectError(
      await search('x'.repeat(66)),
      400,
      'Bad Request',
      'fullName must be shorter than or equal to 65 characters',
    );
  });

  it('sorts by the given columns', async () => {
    const { list } = await createPeople(await adminToken());

    expect(firstNames((await list('&asc=firstName')).body)).toEqual(['Ada', 'Bea', 'Cyd']);
    expect(firstNames((await list('&asc=lastName')).body)).toEqual(['Bea', 'Cyd', 'Ada']);
    expect(firstNames((await list('&asc=role&asc=lastName')).body)).toEqual(['Bea', 'Cyd', 'Ada']);
    expect(firstNames((await list('&asc=role&desc=lastName')).body)).toEqual(['Ada', 'Cyd', 'Bea']);
  });

  it('prefers desc when a column is given in both directions', async () => {
    const { list } = await createPeople(await adminToken());

    const { body } = await list('&asc=firstName&desc=firstName');

    expect(firstNames(body)).toEqual(['Cyd', 'Bea', 'Ada']);
  });

  it('sorts by id, highest first, unless asc is given', async () => {
    const { people, list } = await createPeople(await adminToken());
    const ids = people
      .map(({ id }) => id)
      .sort()
      .reverse();
    const listedIds = async (query?: string) =>
      (await list(query)).body.data.result.map(({ id }: any) => id);

    expect(await listedIds()).toEqual(ids);
    // `desc` alone has no visible effect: the default sort by id still comes first.
    expect(await listedIds('&desc=firstName')).toEqual(ids);
    expect(await listedIds('&desc=lastName')).toEqual(ids);
  });

  it('answers 500 when sorting by an unknown column', async () => {
    const { list } = await createPeople(await adminToken());

    expectInternalError(await list('&asc=nope'));
    expectInternalError(await list('&desc=nope'));
  });

  it('pages with page and take, and total counts every match', async () => {
    const { list } = await createPeople(await adminToken());
    const names = async (query: string) => {
      const { status, body } = await list(`&asc=firstName${query}`);
      expect(status).toBe(200);
      expect(body.data.total).toBe(3);
      return firstNames(body);
    };

    expect(await names('&take=1')).toEqual(['Ada']);
    expect(await names('&take=1&page=2')).toEqual(['Bea']);
    expect(await names('&take=2&page=2')).toEqual(['Cyd']);
    expect(await names('&take=2&page=9')).toEqual([]);
    expect(await names('&take=100')).toEqual(['Ada', 'Bea', 'Cyd']);
  });

  it.each([
    ['take=101', ['take must not be greater than 100']],
    ['take=0', ['take must not be less than 1']],
    ['take=x', ['take must not be greater than 100', 'take must not be less than 1']],
    ['page=0', ['page must not be less than 1']],
    ['page=x', ['page must not be less than 1']],
    ['asc=', ['each value in asc should not be empty']],
    ['desc=', ['each value in desc should not be empty']],
    ['foo=1', ['property foo should not exist']],
  ])('rejects %s', async (query, messages) => {
    const response = await api(`/users?${query}`, { token: await adminToken() });

    expectError(response, 400, 'Bad Request', ...messages);
  });

  it('returns only the selected columns', async () => {
    const { people, list } = await createPeople(await adminToken());

    const { status, body } = await list('&select=id&select=firstName&asc=firstName');

    expect(status).toBe(200);
    expect(body.data).toEqual({
      result: people.map(({ id, firstName }) => ({ id, firstName })),
      total: 3,
    });
  });

  it('answers 404 when the sort column is not among the selected ones', async () => {
    const { list } = await createPeople(await adminToken());

    // The default sort is by id, so leaving out id is enough.
    expectError(await list('&select=firstName'), 404, 'Not Found', 'USERS_NOT_FOUND');
    expectError(await list('&select=id&asc=firstName'), 404, 'Not Found', 'USERS_NOT_FOUND');
  });

  it('answers 500 for an unknown column', async () => {
    const { list } = await createPeople(await adminToken());

    expectInternalError(await list('&select=nope'));
  });

  it('leaves out cover with eager=false', async () => {
    const { list } = await createPeople(await adminToken());

    const { body } = await list('&eager=false');

    expect(keysOf(body.data.result[0])).toEqual(USER_KEYS.filter((key) => key !== 'cover'));
  });
});

describe('cover on users', () => {
  it('is the download URL of an uploaded file, on one user and in the list', async () => {
    const lastName = randomUUID().slice(0, 8);
    const user = await signUp({ lastName });
    const id = await userId(user.token);
    const file = await upload(user.token);
    const token = await adminToken();
    const expected = {
      id,
      role: 'USER',
      firstName: 'Ann',
      lastName,
      email: user.email,
      createdAt: expect.stringMatching(TIMESTAMP),
      updatedAt: expect.stringMatching(TIMESTAMP),
      // The host comes from the server's CDN setting.
      cover: expect.stringMatching(new RegExp(`^https?://[^/]+/api/v1/files/download/${file.id}$`)),
    };

    const one = await api(`/users/${id}`, { token });
    expect(one.status).toBe(200);
    expect(one.body).toEqual({ error: 'Ok', data: expected });

    const list = await api(`/users?fullName=${lastName}`, { token });
    expect(list.status).toBe(200);
    expect(list.body).toEqual({ error: 'Ok', data: { result: [expected], total: 1 } });
  });
});

describe('users as a regular user', () => {
  it('reads any user, but cannot list, create, update or delete', async () => {
    const { token } = await signUp();
    const other = await signUp();
    const id = await userId(other.token);
    const forbidden = [403, 'Forbidden', 'AUTH_FORBIDDEN'] as const;

    const read = await api(`/users/${id}`, { token });
    expect(read.status).toBe(200);
    expect(read.body.error).toBe('Ok');
    expect(keysOf(read.body.data)).toEqual(USER_KEYS);
    expect(read.body.data.email).toBe(other.email);

    expectError(await api('/users', { token }), ...forbidden);
    expectError(await createUser(token, newUser()), ...forbidden);
    expectError(
      await api(`/users/${id}`, { method: 'PATCH', token, body: { firstName: 'Dan' } }),
      ...forbidden,
    );
    expectError(await api(`/users/${id}`, { method: 'DELETE', token }), ...forbidden);

    expect((await api('/auth/profile', { token: other.token })).body.data.firstName).toBe('Ann');
  });

  it('checks the role before the input', async () => {
    const { token } = await signUp();

    expectError(await api('/users?take=101', { token }), 403, 'Forbidden', 'AUTH_FORBIDDEN');
    expectError(await createUser(token, {}), 403, 'Forbidden', 'AUTH_FORBIDDEN');
  });
});

describe('users signed out', () => {
  it.each([
    ['POST', '/users'],
    ['GET', '/users'],
    ['GET', `/users/${randomUUID()}`],
    ['PATCH', `/users/${randomUUID()}`],
    ['DELETE', `/users/${randomUUID()}`],
  ])('%s %s answers 401', async (method, path) => {
    const body = method === 'POST' || method === 'PATCH' ? {} : undefined;

    expectError(await api(path, { method, body }), 401, 'Unauthorized', 'AUTH_INVALID_TOKEN');
  });
});
