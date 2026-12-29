import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { get } from 'node:http';
import type { AddressInfo } from 'node:net';

import { Logger } from '@nestjs/common';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { UserRoleEnum } from '@repo/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../../app.module.js';
import { configureApp, createAdapter } from '../../app.setup.js';
import { ConfigService } from '../../config/index.js';
import { AuthService } from '../auth/index.js';

import { FilesService } from './index.js';

// Over HTTP, because uploads, validation and downloads only work together in the real app.
describe('/files', () => {
  const config = new ConfigService();

  let app: NestNodeApplication;
  let origin: string;
  let token: string;

  const send = async (path: string, init: RequestInit = {}) => {
    const headers = { authorization: `Bearer ${token}` };
    const response = await fetch(`${origin}/files${path}`, { ...init, headers });
    return { status: response.status, body: await response.json() };
  };
  const formOf = (...parts: [name: string, value: string | Blob, filename?: string][]) => {
    const form = new FormData();
    for (const [name, value, filename] of parts) {
      if (typeof value === 'string') form.append(name, value);
      else form.append(name, value, filename);
    }
    return form;
  };
  const post = (form: FormData) => send('', { method: 'POST', body: form });
  const image = (content: string | Buffer<ArrayBuffer>) =>
    new Blob([content], { type: 'image/png' });
  const upload = async (content: string | Buffer<ArrayBuffer>, title = 'a.png') => {
    const { status, body } = await post(formOf(['file', image(content), title]));
    expect(status).toBe(201);
    return body.data;
  };
  const badRequest = (...message: string[]) => ({
    status: 400,
    body: { error: 'Bad Request', statusCode: 400, message },
  });
  const stored = () => readdirSync(config.getDest('STORE_DEST'));

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestNodeApplication>(createAdapter(config), {
      logger: false,
    });
    await configureApp(app).listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    origin = `http://127.0.0.1:${port}/api/v1`;
  });

  // A new user each time, so that lists hold only the test's own files.
  beforeEach(async () => {
    const user = {
      firstName: 'Ann',
      lastName: 'Lee',
      email: `${randomUUID()}@e.mail`,
      password: 'password1',
      role: UserRoleEnum.USER,
    };
    token = (await app.get(AuthService).createUser({ ...user })).token;
  });

  afterAll(() => app.close());

  describe('POST with something else than a file in `file`', () => {
    it.each<[string, FormData]>([
      ['nothing', formOf()],
      ['text', formOf(['file', 'text'])],
      ['text twice', formOf(['file', 'a'], ['file', 'b'])],
      ['a list of text', formOf(['file[]', 'text'])],
      ['an empty name and an image type', formOf(['file', image('x'), ''])],
    ])('should answer 400 for %s', async (_, form) => {
      const before = stored();
      expect(await post(form)).toEqual(badRequest('file should not be empty'));
      expect(stored()).toEqual(before);
    });

    // Multer makes an object of such names. Taken for an upload, it would give its sender any
    // stored file: to download, or to delete.
    it.each(['1', '0'])('should not take text fields for a file: fileSize %s', async (fileSize) => {
      const { filename } = await upload('secret');
      const fields = { filename, fileSize, title: 'a', extname: '', encoding: '7bit' };
      const parts = Object.entries({ ...fields, mimetype: 'image/png' }).map(
        ([name, value]) => [`file[${name}]`, value] as [string, string],
      );

      expect(await post(formOf(...parts))).toEqual(badRequest('file should not be empty'));
      expect(stored()).toContain(filename);
    });
  });

  // class-transformer leaves these names out without an error.
  it.each(Object.getOwnPropertyNames(Object.prototype))(
    'should refuse a second file in the field %s and store nothing',
    async (name) => {
      const before = stored();
      const form = formOf(['file', image('abc'), 'a.png'], [name, image('abc'), 'b.png']);
      expect(await post(form)).toEqual(badRequest('Invalid field name'));
      expect(stored()).toEqual(before);
    },
  );

  it('should store and delete the file with its row', async () => {
    const { id, filename } = await upload('abc');
    const path = config.getDest('STORE_DEST', filename);
    expect(existsSync(path)).toBe(true);

    expect((await send(`/${id}`, { method: 'DELETE' })).status).toBe(200);
    expect(existsSync(path)).toBe(false);
  });

  it('should leave no file behind when the row cannot be saved', async () => {
    const before = stored();
    expect((await post(formOf(['file', image(''), 'a.png']))).status).toBe(409);
    expect((await post(formOf(['file', image('abc'), 'a'.repeat(257)]))).status).toBe(409);
    expect(stored()).toEqual(before);
  });

  describe('GET', () => {
    it('should keep the upload order without sorting', async () => {
      const uploaded = ['c.png', 'a.png', 'e.png', 'b.png', 'd.png'];
      for (const title of uploaded) await upload('abc', title);

      const pages = [];
      for (const page of [1, 2, 3, 4, 5]) {
        pages.push((await send(`?take=1&page=${page}`)).body.data.result[0].title);
      }

      expect(pages).toEqual(uploaded);
      expect((await send('?select=title')).body.data).toEqual({
        result: uploaded.map((title) => ({ title })),
        total: 5,
      });
    });

    it('should page and sort by a column that is not selected', async () => {
      for (const title of ['c.png', 'a.png', 'b.png']) await upload('abc', title);

      expect(await send('?asc=createdAt&select=title&take=2&page=2')).toEqual({
        status: 200,
        body: { error: 'Ok', data: { result: [{ title: 'b.png' }], total: 3 } },
      });
      expect(await send('?select=title&desc=title&take=2')).toMatchObject({
        status: 200,
        body: { data: { result: [{ title: 'c.png' }, { title: 'b.png' }], total: 3 } },
      });
    });

    // Postgres would round such a limit: 1.5 to 2.
    it.each([1.4, 1.5, 2.5])('should put each file on one page with take=%s', async (take) => {
      const uploaded = ['a.png', 'b.png', 'c.png', 'd.png', 'e.png'];
      for (const title of uploaded) await upload('abc', title);

      const titles: string[] = [];
      for (const page of [1, 2, 3, 4, 5]) {
        const { body } = await send(`?take=${take}&page=${page}`);
        expect(body.data.total).toBe(5);
        titles.push(...body.data.result.map(({ title }) => title));
      }

      expect(titles).toEqual(uploaded);
    });

    it.each(['asc', 'desc'])('should answer 400 for an unknown column in %s', async (name) => {
      const expected = badRequest(`each value in ${name} must be a column of a file`);
      for (const column of ['nope', '__proto__', 'constructor']) {
        expect.soft(await send(`?${name}=title&${name}=${column}`)).toEqual(expected);
      }
    });
  });

  describe('GET /download', () => {
    it('should survive resizing a text that was uploaded as an image', async () => {
      const { id } = await upload('not an image');

      const response = await fetch(`${origin}/files/download/${id}?width=10`);

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ statusCode: 500, message: 'Internal server error' });
      expect((await send('')).status).toBe(200);
      expect(await (await fetch(`${origin}/files/download/${id}`)).text()).toBe('not an image');
    });

    it.each(['width', 'height'])('should not enlarge for the largest %s', async (side) => {
      const { id } = await upload(readFileSync('test/fixtures/small.png'));

      const response = await fetch(`${origin}/files/download/${id}?${side}=1e30`);

      expect(response.status).toBe(200);
      const png = Buffer.from(await response.arrayBuffer());
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([40, 30]);
    });

    it('should survive a client that leaves', async () => {
      const errors = vi.spyOn(Logger.prototype, 'error');
      // Close to the upload limit, so that most of it is still to be sent.
      const { id } = await upload(randomBytes(4_900_000));
      const finished = vi.spyOn(app.get(FilesService), 'downloadOne');

      await new Promise<void>((resolve) => {
        const request = get(`${origin}/files/download/${id}`, { agent: false }, (response) => {
          response.once('data', () => request.destroy());
          response.on('error', () => undefined).once('close', resolve);
        });
      });

      await finished.mock.results[0].value;
      expect(errors).not.toHaveBeenCalled();
      expect((await send('')).status).toBe(200);
      errors.mockRestore();
      finished.mockRestore();
    });
  });
});
