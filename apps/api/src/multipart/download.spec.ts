import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeS3, startMultipartApp, type MultipartApp } from '../../test/utils/index.js';
import { ConfigService } from '../config/index.js';

const s3 = new FakeS3();
const errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

beforeAll(() => s3.start());
afterAll(() => s3.stop());

describe.each(['local', 's3'])('downloads: %s', (driver) => {
  let app: MultipartApp;

  const store = async (name: string, body: Buffer): Promise<void> => {
    if (driver === 's3') s3.objects.set(name, { body, type: 'image/png' });
    else await writeFile(new ConfigService().getDest('STORE_DEST', name), body);
  };
  /** Open files, or answers that S3 is still sending. */
  const held = (): number => (driver === 's3' ? s3.answering : readdirSync('/dev/fd').length);
  const url = (name: string) => `${app.origin}/uploads/${name}`;

  beforeAll(async () => {
    app = await startMultipartApp(driver, s3);
  });
  beforeEach(() => {
    s3.reset();
    errors.mockClear();
  });
  afterAll(() => app.close());

  it('should send the file with its type', async () => {
    await store('image', Buffer.from('abc'));

    const response = await fetch(url('image'));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(await response.text()).toBe('abc');
  });

  it('should answer 404 for a missing file', async () => {
    const response = await fetch(url('missing'));

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: 'Not Found',
      statusCode: 404,
      message: ['FILE_NOT_FOUND'],
    });
  });

  it('should answer 500 when a file that is not an image has to be resized', async () => {
    await store('text', Buffer.from('not an image'));

    const response = await fetch(`${url('text')}?width=10`);

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ statusCode: 500, message: 'Internal server error' });
    expect(await (await fetch(url('text'))).text()).toBe('not an image');
  });

  it('should release the file when the client leaves', async () => {
    // Far more than the sockets in between can hold.
    await store('large', randomBytes(40_000_000));
    await (await fetch(url('large'))).arrayBuffer();
    const before = held();

    for (let i = 0; i < 5; i++) {
      await new Promise<void>((resolve) => {
        const download = get(url('large'), { agent: false }, (response) => {
          response.once('data', () => download.destroy());
          response.on('error', () => undefined).once('close', resolve);
        });
      });
    }

    await vi.waitFor(() => expect(held()).toBeLessThanOrEqual(before));
    expect((await (await fetch(url('large'))).arrayBuffer()).byteLength).toBe(40_000_000);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe('downloads: s3 out of order', () => {
  let app: MultipartApp;

  beforeAll(async () => {
    app = await startMultipartApp('s3', s3);
  });
  beforeEach(() => {
    s3.reset();
    errors.mockClear();
    s3.objects.set('image', { body: randomBytes(1_000_000), type: 'image/png' });
  });
  afterAll(() => app.close());

  it('should not answer 404 when S3 refuses access', async () => {
    s3.failure = () => ({ status: 403, code: 'AccessDenied' });
    expect((await fetch(`${app.origin}/uploads/image`)).status).toBe(500);
  });

  it('should break off the response when S3 breaks off', async () => {
    s3.sendBody = (response, body) =>
      response.write(body.subarray(0, 500_000), () => response.destroy());

    await expect(
      fetch(`${app.origin}/uploads/image`).then((response) => response.arrayBuffer()),
    ).rejects.toThrow();
    expect(errors).toHaveBeenCalledOnce();

    s3.sendBody = (response, body) => response.end(body);
    const { byteLength } = await (await fetch(`${app.origin}/uploads/image`)).arrayBuffer();
    expect(byteLength).toBe(1_000_000);
  });

  it('should release S3 when the client leaves before it answers', async () => {
    let answer: () => void;
    s3.sendBody = (response, body) => {
      answer = () => response.write(body.subarray(0, 500_000));
      response.flushHeaders();
    };
    const download = get(`${app.origin}/uploads/image`).on('error', () => undefined);
    await vi.waitFor(() => expect(s3.requests).toEqual(['GET image']));
    download.destroy();
    answer();

    await vi.waitFor(() => expect(s3.answering).toBe(0));
  });

  it.each(['', '?width=10'])('should not wait for S3 once the client left%s', async (query) => {
    s3.sendBody = (response) => response.flushHeaders();
    const download = get(`${app.origin}/uploads/image${query}`).on('error', () => undefined);
    await vi.waitFor(() => expect(s3.requests).toEqual(['GET image']));
    // Until the API has the headers and waits for the first byte.
    await sleep(50);

    download.destroy();

    await vi.waitFor(() => expect(s3.answering).toBe(0));
    expect(errors).not.toHaveBeenCalled();
  });
});
