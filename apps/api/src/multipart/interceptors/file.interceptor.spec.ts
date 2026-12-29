import { randomBytes } from 'node:crypto';
import { request } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeS3, startMultipartApp, type MultipartApp } from '../../../test/utils/index.js';
import type { StorageService } from '../storage.service.js';

import { FileInterceptor } from './file.interceptor.js';

type Part = [name: string, content: Buffer | string, title?: string, type?: string];

const s3 = new FakeS3();
const errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
const png = Buffer.from('any bytes');
const LIMIT = 5_000_000;

const formOf = (...parts: Part[]): FormData => {
  const form = new FormData();
  for (const [name, content, title = 'a.png', type = 'image/png'] of parts) {
    if (typeof content === 'string') form.append(name, content);
    else form.append(name, new Blob([new Uint8Array(content)], { type }), title);
  }
  return form;
};

beforeAll(() => s3.start());
afterAll(() => s3.stop());

describe('FileInterceptor', () => {
  it('should be defined', () => {
    expect(new FileInterceptor({} as StorageService)).toBeDefined();
  });

  it('should refuse a size limit that is not a whole number', () => {
    const limits: any = { fileSize: '5MB' };
    expect(() => new FileInterceptor({} as StorageService, { limits })).toThrow('limits.fileSize');
  });
});

describe.each(['local', 's3'])('FileInterceptor: %s', (driver) => {
  let app: MultipartApp;

  const post = async (body: BodyInit, path = '', headers: Record<string, string> = {}) => {
    const response = await fetch(`${app.origin}/uploads${path}`, {
      method: 'POST',
      headers: { authorization: 'yes', ...headers },
      body,
    });
    return { status: response.status, body: await response.json() };
  };
  /**
   * For requests that are answered, or given up, before the app is done with their files. An empty
   * store isn't enough then: a file may still be about to appear, also in the middle of the next test
   */
  const nothingStored = () =>
    vi.waitFor(
      () => {
        expect(app.working()).toBe(0);
        expect(app.stored()).toEqual([]);
      },
      { timeout: 4000 },
    );

  beforeAll(async () => {
    app = await startMultipartApp(driver, s3);
  });
  beforeEach(() => {
    s3.reset();
    app.clear();
    errors.mockClear();
  });
  afterAll(() => app.close());

  it('should be return mock file', async () => {
    const { status, body } = await post(formOf(['file', png, 'фото.png']));

    expect(status).toBe(201);
    expect(body.data).toEqual({
      file: {
        title: 'фото.png',
        filename: expect.stringMatching(/^[0-9a-f]{32}$/),
        fileSize: '9',
        mimetype: 'image/png',
        encoding: '7bit',
        extname: '.png',
      },
      isUploadedFile: true,
    });
    expect(app.stored()).toEqual([body.data.file.filename]);
  });

  it('should be return mock value', async () => {
    const { body } = await post(formOf(['title', 'value'], ['file', png]), '/any');
    expect(body.data).toEqual({
      title: 'value',
      file: expect.objectContaining({ title: 'a.png' }),
    });
  });

  it('should accept a file of exactly the limit, complete', async () => {
    const content = randomBytes(LIMIT);

    const { status, body } = await post(formOf(['file', content]));

    expect(status).toBe(201);
    expect(body.data.file.fileSize).toBe('5000000');
    const response = await fetch(`${app.origin}/uploads/${body.data.file.filename}`);
    expect(Buffer.from(await response.arrayBuffer()).equals(content)).toBe(true);
  });

  it.each([LIMIT + 1, 6_000_000])(
    'should be return payload to large exception: %i bytes',
    async (size) => {
      const { status, body } = await post(formOf(['file', randomBytes(size)]));

      expect(status).toBe(413);
      expect(body).toEqual({
        error: 'Payload Too Large',
        statusCode: 413,
        message: ['File too large'],
      });
      expect(app.stored()).toEqual([]);
    },
  );

  it('should refuse a type that is not allowed', async () => {
    const { status, body } = await post(formOf(['file', png, 'a.txt', 'text/plain']));

    // Without `error`, unlike the others, as in the old app.
    expect(status).toBe(415);
    expect(body).toEqual({ statusCode: 415, message: ['Unsupported Media Type'] });
    expect(app.stored()).toEqual([]);
  });

  it.each<[string, Part, number]>([
    ['is too large', ['second', randomBytes(6_000_000)], 413],
    ['has a type that is not allowed', ['second', png, 'a.txt', 'text/plain'], 415],
  ])('should store nothing when a later file %s', async (_name, second, status) => {
    expect((await post(formOf(['first', png], second), '/any')).status).toBe(status);
    expect(app.stored()).toEqual([]);
  });

  it('should keep only the last file of a field', async () => {
    const { status, body } = await post(
      formOf(['file', png, '1.png'], ['file', png, '2.png'], ['file', png, '3.png']),
    );

    expect(status).toBe(201);
    expect(body.data.file.title).toBe('3.png');
    expect(app.stored()).toEqual([body.data.file.filename]);
  });

  it('should store nothing when validation fails', async () => {
    const { status, body } = await post(
      formOf(['file', png], ['file', png], ['other', png], ['extra', '1']),
    );

    expect(status).toBe(400);
    expect(body.message.sort()).toEqual([
      'property extra should not exist',
      'property other should not exist',
    ]);
    await nothingStored();
  });

  const nameless = (type: string) =>
    post(
      '--x\r\nContent-Disposition: form-data; name="file"; filename=""\r\n' +
        `Content-Type: ${type}\r\n\r\nabc\r\n--x--\r\n`,
      '',
      { 'content-type': 'multipart/form-data; boundary=x' },
    );

  // What a browser sends when no file was chosen.
  it('should answer 400 for a file without a name', async () => {
    const { status, body } = await nameless('application/octet-stream');

    expect(status).toBe(400);
    expect(body.message).toEqual(['file should not be empty']);
    expect(app.stored()).toEqual([]);
  });

  it('should hand on text sent as the file', async () => {
    const asText = { file: 'text', isUploadedFile: false };
    expect((await post(formOf(['file', 'text']))).body.data).toEqual(asText);
    // Multer's parser takes a part without a name for text if it has another type.
    expect((await nameless('image/png')).body.data).toEqual({ ...asText, file: 'abc' });
    expect(app.stored()).toEqual([]);
  });

  // Validation drops these names without an error, so the bytes would stay.
  it.each(['__proto__', 'constructor'])('should refuse a file in the field %s', async (name) => {
    const { status } = await post(formOf(['file', png], [name, png]));

    expect(status).toBe(400);
    expect(app.stored()).toEqual([]);
  });

  it('should answer 406 when the request is not multipart', async () => {
    const expected = {
      status: 406,
      body: { statusCode: 406, message: 'the request is not multipart' },
    };
    expect(await post('{}', '', { 'content-type': 'application/json' })).toEqual(expected);
    expect(await post(undefined)).toEqual(expected);
  });

  it('should answer 400 for a form that is cut short', async () => {
    const { status } = await post(
      '--x\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\n' +
        'Content-Type: image/png\r\n\r\nabc',
      '',
      { 'content-type': 'multipart/form-data; boundary=x' },
    );

    expect(status).toBe(400);
    await nothingStored();
  });

  it('should check who is asking before it reads the file', async () => {
    const response = await fetch(`${app.origin}/uploads`, {
      method: 'POST',
      body: formOf(['file', png]),
    });

    expect(response.status).toBe(401);
    expect(app.stored()).toEqual([]);
    expect(s3.requests).toEqual([]);
  });

  it('should store nothing when the client leaves during the upload', async () => {
    const head = (name: string) =>
      `--x\r\nContent-Disposition: form-data; name="${name}"; filename="a.png"\r\n` +
      'Content-Type: image/png\r\n\r\n';
    const upload = request(`${app.origin}/uploads/any`, {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=x' },
    }).on('error', () => undefined);
    upload.write(`${head('first')}abc\r\n${head('second')}`);
    upload.write(Buffer.alloc(1_000_000));
    // The first file is complete by now.
    await vi.waitFor(() => expect(app.stored()).not.toEqual([]));

    upload.destroy();

    await nothingStored();
    expect((await post(formOf(['file', png]))).status).toBe(201);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('FileInterceptor: s3 out of order', () => {
  let app: MultipartApp;

  beforeAll(async () => {
    s3.reset();
    app = await startMultipartApp('s3', s3);
  });
  beforeEach(() => {
    s3.reset();
    errors.mockClear();
  });
  afterAll(() => app.close());

  /** Sends one file and the start of a second, and leaves when told to. */
  const leavingClient = () => {
    const head = (name: string) =>
      `--x\r\nContent-Disposition: form-data; name="${name}"; filename="a.png"\r\n` +
      'Content-Type: image/png\r\n\r\n';
    const upload = request(`${app.origin}/uploads/any`, {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=x' },
    }).on('error', () => undefined);
    upload.write(`${head('first')}abc\r\n${head('second')}abc`);
    return upload;
  };

  it('should log that S3 refused a file even if the client leaves before the answer', async () => {
    s3.failure = (name) =>
      name.startsWith('PUT') ? { status: 403, code: 'AccessDenied' } : undefined;
    const client = leavingClient();
    await vi.waitFor(() => expect(s3.requests).toHaveLength(2));
    await sleep(50);

    client.destroy();

    await vi.waitFor(() => expect(errors).toHaveBeenCalledOnce());
  });

  it('should log that S3 refused a file even if the client left before', async () => {
    let answer: () => void;
    s3.answerPut = (response) => {
      answer = () => response.writeHead(403).end();
    };
    const client = leavingClient();
    await vi.waitFor(() => expect(answer).toBeDefined());
    client.destroy();
    await sleep(50);
    expect(errors).not.toHaveBeenCalled();

    answer();

    await vi.waitFor(() => expect(errors).toHaveBeenCalledOnce());
  });

  it('should answer 500 without details when S3 refuses the file', async () => {
    s3.failure = (name) =>
      name.startsWith('PUT') ? { status: 403, code: 'AccessDenied' } : undefined;

    const response = await fetch(`${app.origin}/uploads/any`, {
      method: 'POST',
      body: formOf(['file', png]),
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ statusCode: 500, message: 'Internal server error' });
    expect(errors).toHaveBeenCalledOnce();
  });
});
