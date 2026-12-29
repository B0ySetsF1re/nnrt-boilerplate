import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  TIMESTAMP,
  UUID,
  api,
  expectError,
  expectInternalError,
  fileForm,
  fixture,
  signUp,
  upload,
  userId,
} from './client.js';

const FILE_KEYS = [
  'id',
  'title',
  'filename',
  'fileSize',
  'mimetype',
  'encoding',
  'extname',
  'createdAt',
  'updatedAt',
].sort();

const png = fixture('small.png'); // 40x30
const jpg = fixture('small.jpg'); // 40x30

const send = (token: string | undefined, form: FormData) =>
  api('/files', { method: 'POST', token, form });

const keysOf = (value: object) => Object.keys(value).sort();

const totalFiles = async (token: string) => (await api('/files', { token })).body.data.total;

function pngSize(image: Buffer) {
  expect(image.subarray(1, 4).toString()).toBe('PNG');
  return { width: image.readUInt32BE(16), height: image.readUInt32BE(20) };
}

describe('POST /files', () => {
  it('stores a PNG and returns its details', async () => {
    const { token } = await signUp();

    const { status, body } = await send(token, fileForm());

    expect(status).toBe(201);
    expect(body).toEqual({
      error: 'Created',
      data: {
        id: expect.stringMatching(UUID),
        title: 'small.png',
        filename: expect.stringMatching(/^[0-9a-f]{32}$/),
        fileSize: String(png.length),
        mimetype: 'image/png',
        encoding: '7bit',
        extname: '.png',
        createdAt: expect.stringMatching(TIMESTAMP),
        updatedAt: expect.stringMatching(TIMESTAMP),
        owner: expect.objectContaining({ id: await userId(token), role: 'USER' }),
      },
    });
  });

  it('stores a JPEG and keeps the case of its extension', async () => {
    const { token } = await signUp();

    const file = await upload(token, { content: jpg, type: 'image/jpeg', title: 'photo.JPG' });

    expect(file).toMatchObject({
      title: 'photo.JPG',
      fileSize: String(jpg.length),
      mimetype: 'image/jpeg',
      extname: '.JPG',
    });
  });

  it('trusts the declared type and does not look at the content', async () => {
    const { token } = await signUp();

    const file = await upload(token, { content: Buffer.from('hi'), title: 'fake.png' });

    expect(file).toMatchObject({ mimetype: 'image/png', fileSize: '2' });
  });

  it('accepts a file of exactly 5,000,000 bytes', async () => {
    const { token } = await signUp();
    const content = Buffer.concat([png, Buffer.alloc(5_000_000 - png.length)]);

    const { fileSize } = await upload(token, { content });

    expect(fileSize).toBe('5000000');
  });

  it('rejects a type that is not allowed', async () => {
    const { token } = await signUp();
    const form = fileForm({ content: Buffer.from('hi'), type: 'text/plain', title: 'a.txt' });

    const { status, body } = await send(token, form);

    // Unlike other errors, this one has no `error` key.
    expect(status).toBe(415);
    expect(body).toEqual({ statusCode: 415, message: ['Unsupported Media Type'] });
    expect(await totalFiles(token)).toBe(0);
  });

  it('answers an empty file with the conflict error', async () => {
    const { token } = await signUp();

    expectError(
      await send(token, fileForm({ content: Buffer.alloc(0) })),
      409,
      'Conflict',
      'FILE_ALREADY_EXIST',
    );
    expect(await totalFiles(token)).toBe(0);
  });

  it('requires the file field', async () => {
    const { token } = await signUp();

    expectError(await send(token, new FormData()), 400, 'Bad Request', 'file should not be empty');
    expectError(
      await send(token, fileForm({ field: 'other' })),
      400,
      'Bad Request',
      'property other should not exist',
      'file should not be empty',
    );
    expect(await totalFiles(token)).toBe(0);
  });

  it('rejects extra form fields', async () => {
    const { token } = await signUp();
    const form = fileForm();
    form.append('extra', '1');

    expectError(await send(token, form), 400, 'Bad Request', 'property extra should not exist');
    expect(await totalFiles(token)).toBe(0);
  });

  it('answers 406 when the request is not multipart', async () => {
    const { token } = await signUp();

    const { status, body } = await api('/files', { method: 'POST', token, body: {} });

    // The wording comes from the old upload library.
    expect(status).toBe(406);
    expect(body).toEqual({ statusCode: 406, message: expect.any(String) });
  });
});

describe('GET /files', () => {
  // Paging and sorting are ignored by the old app. fixes.e2e-spec.ts covers the wanted behaviour,
  // so nothing here depends on the order.

  it("lists the user's own files with a total", async () => {
    const { token } = await signUp();
    const other = await signUp();
    const { id } = await upload(token);
    await upload(other.token);

    const { status, body } = await api('/files', { token });

    expect(status).toBe(200);
    expect(body).toEqual({
      error: 'Ok',
      data: {
        result: [
          {
            id,
            title: 'small.png',
            filename: expect.stringMatching(/^[0-9a-f]{32}$/),
            fileSize: String(png.length),
            mimetype: 'image/png',
            encoding: '7bit',
            extname: '.png',
            createdAt: expect.stringMatching(TIMESTAMP),
            updatedAt: expect.stringMatching(TIMESTAMP),
          },
        ],
        total: 1,
      },
    });
  });

  it('returns an empty list', async () => {
    const { token } = await signUp();

    const { status, body } = await api('/files', { token });

    expect(status).toBe(200);
    expect(body).toEqual({ error: 'Ok', data: { result: [], total: 0 } });
  });

  it('limits the list with take, and total counts every file', async () => {
    const { token } = await signUp();
    for (const title of ['a.png', 'b.png', 'c.png']) await upload(token, { title });

    const { status, body } = await api('/files?take=2', { token });

    expect(status).toBe(200);
    expect(body.data.result).toHaveLength(2);
    expect(body.data.total).toBe(3);
  });

  it('returns only the selected columns', async () => {
    const { token } = await signUp();
    const { id } = await upload(token);

    const { status, body } = await api('/files?select=id&select=title', { token });

    expect(status).toBe(200);
    expect(body.data).toEqual({ result: [{ id, title: 'small.png' }], total: 1 });
  });

  it('returns a column selected without id', async () => {
    const { token } = await signUp();
    for (const title of ['a.png', 'b.png']) await upload(token, { title });

    const { status, body } = await api('/files?select=title', { token });

    // The same request on /users answers 404.
    expect(status).toBe(200);
    expect(body).toEqual({ error: 'Ok', data: { result: expect.any(Array), total: 2 } });
    expect(body.data.result).toHaveLength(2);
    expect(body.data.result).toEqual(
      expect.arrayContaining([{ title: 'a.png' }, { title: 'b.png' }]),
    );
  });

  it('answers 500 for an unknown column', async () => {
    const { token } = await signUp();

    expectInternalError(await api('/files?select=nope', { token }));
  });

  it.each([
    ['take=101', 'take must not be greater than 100'],
    ['take=0', 'take must not be less than 1'],
    ['page=0', 'page must not be less than 1'],
    ['title=small', 'property title should not exist'],
    ['foo=1', 'property foo should not exist'],
  ])('rejects %s', async (query, message) => {
    const { token } = await signUp();

    expectError(await api(`/files?${query}`, { token }), 400, 'Bad Request', message);
  });
});

describe('GET /files/:id', () => {
  it('returns the file details without the owner', async () => {
    const { token } = await signUp();
    const uploaded = await upload(token);

    const { status, body } = await api(`/files/${uploaded.id}`, { token });

    expect(status).toBe(200);
    expect(body).toEqual({ error: 'Ok', data: { ...uploaded, owner: undefined } });
    expect(keysOf(body.data)).toEqual(FILE_KEYS);
  });

  it('returns only the selected columns', async () => {
    const { token } = await signUp();
    const { id } = await upload(token);

    const { status, body } = await api(`/files/${id}?select=title`, { token });

    expect(status).toBe(200);
    expect(body).toEqual({ error: 'Ok', data: { title: 'small.png' } });
  });

  it('answers 500 for an unknown column', async () => {
    const { token } = await signUp();
    const { id } = await upload(token);

    expectInternalError(await api(`/files/${id}?select=nope`, { token }));
  });

  it('rejects an unknown query parameter', async () => {
    const { token } = await signUp();
    const { id } = await upload(token);

    expectError(
      await api(`/files/${id}?foo=1`, { token }),
      400,
      'Bad Request',
      'property foo should not exist',
    );
  });
});

describe('DELETE /files/:id', () => {
  it('deletes the file and returns it without id', async () => {
    const { token } = await signUp();
    const uploaded = await upload(token);
    const { id } = uploaded;

    const { status, body } = await api(`/files/${id}`, { method: 'DELETE', token });

    expect(status).toBe(200);
    expect(body).toEqual({
      error: 'Ok',
      data: { ...uploaded, id: undefined, owner: undefined },
    });
    expect(keysOf(body.data)).toEqual(FILE_KEYS.filter((key) => key !== 'id'));
    expect(await totalFiles(token)).toBe(0);
    expectError(await api(`/files/${id}`, { token }), 404, 'Not Found', 'FILE_NOT_FOUND');
    expectError(await api(`/files/download/${id}`), 404, 'Not Found', 'FILE_NOT_FOUND');
  });
});

describe('files that are missing or not yours', () => {
  it.each(['GET', 'DELETE'])(
    '%s answers 404 for an unknown id, 400 for a bad one',
    async (method) => {
      const { token } = await signUp();

      expectError(
        await api(`/files/${randomUUID()}`, { method, token }),
        404,
        'Not Found',
        'FILE_NOT_FOUND',
      );
      expectError(
        await api('/files/nope', { method, token }),
        400,
        'Bad Request',
        'id must be a UUID',
      );
    },
  );

  it("hides another user's file", async () => {
    const owner = await signUp();
    const other = await signUp();
    const { id } = await upload(owner.token);

    for (const method of ['GET', 'DELETE']) {
      expectError(
        await api(`/files/${id}`, { method, token: other.token }),
        404,
        'Not Found',
        'FILE_NOT_FOUND',
      );
    }
    expect((await api(`/files/${id}`, { token: owner.token })).status).toBe(200);
  });

  it('answers 401 when signed out', async () => {
    const { token } = await signUp();
    const { id } = await upload(token);
    const unauthorized = [401, 'Unauthorized', 'AUTH_INVALID_TOKEN'] as const;

    expectError(await send(undefined, fileForm()), ...unauthorized);
    expectError(await api('/files'), ...unauthorized);
    expectError(await api(`/files/${id}`), ...unauthorized);
    expectError(await api(`/files/${id}`, { method: 'DELETE' }), ...unauthorized);
  });
});

describe('GET /files/download/:id', () => {
  it('returns the exact file to anyone, signed in or not', async () => {
    const { token } = await signUp();
    const { id } = await upload(token);

    const { status, headers, body } = await api(`/files/download/${id}`);

    expect(status).toBe(200);
    expect(headers.get('content-type')).toBe('image/png');
    expect(body.equals(png)).toBe(true);
    // A bad token doesn't matter either.
    expect((await api(`/files/download/${id}`, { token: 'abc' })).status).toBe(200);
  });

  it('resizes and keeps the proportions', async () => {
    const { token } = await signUp();
    const { id } = await upload(token);
    const download = async (query: string) => {
      const { status, headers, body } = await api(`/files/download/${id}?${query}`);
      expect(status).toBe(200);
      expect(headers.get('content-type')).toBe('image/png');
      return pngSize(body);
    };

    expect(await download('width=20')).toEqual({ width: 20, height: 15 });
    expect(await download('height=10')).toEqual({ width: 13, height: 10 });
    expect(await download('width=10&height=10')).toEqual({ width: 10, height: 10 });
  });

  it('never enlarges', async () => {
    const { token } = await signUp();
    const { id } = await upload(token);

    const { status, body } = await api(`/files/download/${id}?width=400`);

    expect(status).toBe(200);
    expect(pngSize(body)).toEqual({ width: 40, height: 30 });
  });

  it('keeps a resized JPEG a JPEG', async () => {
    const { token } = await signUp();
    const { id } = await upload(token, { content: jpg, type: 'image/jpeg', title: 'small.jpg' });

    const { status, headers, body } = await api(`/files/download/${id}?width=20`);

    expect(status).toBe(200);
    expect(headers.get('content-type')).toBe('image/jpeg');
    expect(body.subarray(0, 3).toString('hex')).toBe('ffd8ff');
    expect(body.equals(jpg)).toBe(false);
  });

  it.each([
    ['width=0', ['width must be a positive number']],
    ['height=-1', ['height must be a positive number']],
    ['width=1.5', ['width must be an integer number']],
    ['width=x', ['width must be a positive number', 'width must be an integer number']],
    ['foo=1', ['property foo should not exist']],
  ])('rejects %s', async (query, messages) => {
    const { token } = await signUp();
    const { id } = await upload(token);

    expectError(await api(`/files/download/${id}?${query}`), 400, 'Bad Request', ...messages);
  });

  it('answers 404 for an unknown id and 400 for a bad one', async () => {
    expectError(await api(`/files/download/${randomUUID()}`), 404, 'Not Found', 'FILE_NOT_FOUND');
    expectError(await api('/files/download/nope'), 400, 'Bad Request', 'id must be a UUID');
  });
});
