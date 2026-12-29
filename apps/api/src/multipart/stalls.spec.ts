import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { get, type IncomingMessage } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

import { Logger } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeS3, startMultipartApp, type MultipartApp } from '../../test/utils/index.js';
import { ConfigService } from '../config/index.js';

const s3 = new FakeS3();
const errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

const open: IncomingMessage[] = [];
/** Asks for a file and reads nothing of it. */
const stall = async (url: string): Promise<IncomingMessage> => {
  const [response] = await once(get(url, { agent: false }), 'response');
  open.push(response);
  response.on('error', () => undefined);
  return response;
};
const upload = (app: MultipartApp) => {
  const body = new FormData();
  body.append('file', new Blob(['a'.repeat(1000)], { type: 'image/png' }), 'a.png');
  const signal = AbortSignal.timeout(4000);
  return fetch(`${app.origin}/uploads/any`, { method: 'POST', body, signal });
};
const download = (app: MultipartApp, name: string) =>
  fetch(`${app.origin}/uploads/${name}`, { signal: AbortSignal.timeout(4000) });

beforeAll(() => s3.start());
beforeEach(() => {
  s3.reset();
  errors.mockClear();
});
afterEach(() => open.splice(0).forEach((response) => response.destroy()));
afterAll(() => s3.stop());

describe.each(['local', 's3'])('stalled clients: %s', (driver) => {
  let app: MultipartApp;

  const start = async (idleMs?: number): Promise<void> => {
    app = await startMultipartApp(driver, s3, idleMs && { idleMs });
  };
  const store = async (name: string, size: number): Promise<Buffer> => {
    const body = randomBytes(size);
    if (driver === 's3') s3.objects.set(name, { body, type: 'image/png' });
    else await writeFile(new ConfigService().getDest('STORE_DEST', name), body);
    return body;
  };
  /** Open files, or answers that S3 is still sending. */
  const held = (): number => (driver === 's3' ? s3.answering : readdirSync('/dev/fd').length);

  afterEach(() => app.close());

  it('should not hold up others with 60 clients that stopped reading', async () => {
    await start();
    await store('large', 5_000_000);
    await store('small', 1);
    await Promise.all(Array.from({ length: 60 }, () => stall(`${app.origin}/uploads/large`)));

    const [small, uploaded] = await Promise.all([download(app, 'small'), upload(app)]);

    expect(small.status).toBe(200);
    expect(uploaded.status).toBe(201);
  });

  it.each(['', '?width=3000'])('should drop a client that reads nothing%s', async (query) => {
    await start(200);
    if (query) {
      const sharp = (await import('sharp')).default;
      const noise = { width: 3000, height: 1500, channels: 3 as const };
      const image = await sharp(randomBytes(3000 * 1500 * 3), { raw: noise })
        .png({ compressionLevel: 0 })
        .toBuffer();
      if (driver === 's3') s3.objects.set('large', { body: image, type: 'image/png' });
      else await writeFile(new ConfigService().getDest('STORE_DEST', 'large'), image);
    } else await store('large', 20_000_000);
    // Clients of the test before may still be on their way out.
    if (driver === 's3') await vi.waitFor(() => expect(held()).toBe(0));
    const before = held();

    const response = await stall(`${app.origin}/uploads/large${query}`);
    // A file to resize is read in full before anything is sent.
    if (!query) expect(held()).toBeGreaterThan(before);

    await vi.waitFor(async () => expect(await app.clients()).toBe(0), 3000);
    // One more than before is the client's own end of the connection, until it reads on.
    const left = driver === 's3' ? 0 : before + 1;
    await vi.waitFor(() => expect(held()).toBeLessThanOrEqual(left));
    response.resume();
    await vi.waitFor(() => expect(response.destroyed).toBe(true));
    expect(response.complete).toBe(false);
    expect(errors).not.toHaveBeenCalled();
  });

  it('should not drop a client that is slow but keeps reading', async () => {
    // Long enough for a busy machine, and half of what the download takes.
    await start(500);
    const body = await store('large', 12_000_000);

    const response = await stall(`${app.origin}/uploads/large`);
    const received: Buffer[] = [];
    const began = Date.now();
    for await (const chunk of response) {
      received.push(chunk);
      // About a second in all.
      await sleep(Math.max(0, (Buffer.byteLength(chunk) / 12_000_000) * 1000));
    }

    expect(Date.now() - began).toBeGreaterThan(600);
    expect(Buffer.concat(received).equals(body)).toBe(true);
  });
});

describe('stalled s3', () => {
  let app: MultipartApp;

  beforeEach(async () => {
    app = await startMultipartApp('s3', s3, { idleMs: 250 });
    s3.objects.set('image', { body: randomBytes(1_000_000), type: 'image/png' });
  });
  afterEach(() => app.close());

  it('should answer 500 when S3 never answers', async () => {
    s3.silent = true;

    const answers = await Promise.all([download(app, 'image'), upload(app)]);

    for (const answer of answers) {
      expect(answer.status).toBe(500);
      expect(await answer.json()).toEqual({ statusCode: 500, message: 'Internal server error' });
    }
    await vi.waitFor(() => expect(s3.answering).toBe(0));
    expect(errors).toHaveBeenCalled();
  });

  it('should answer 500 when every connection stays taken', async () => {
    await app.close();
    app = await startMultipartApp('s3', s3, { connections: 1, connectMs: 200 });
    s3.objects.set('large', { body: randomBytes(20_000_000), type: 'image/png' });
    await stall(`${app.origin}/uploads/large`);

    expect((await download(app, 'image')).status).toBe(500);
    // Uploads have connections of their own.
    expect((await upload(app)).status).toBe(201);
  });

  it.each(['', '?width=10'])('should answer 500 when S3 sends no file%s', async (query) => {
    s3.sendBody = (response) => response.flushHeaders();

    const answer = await download(app, `image${query}`);

    expect(answer.status).toBe(500);
    expect(answer.headers.get('content-type')).toContain('application/json');
    await vi.waitFor(() => expect(s3.answering).toBe(0));
    expect(errors).toHaveBeenCalledOnce();
  });

  it('should answer 500 when S3 breaks off before the first byte', async () => {
    s3.sendBody = (response) => {
      response.flushHeaders();
      setTimeout(() => response.destroy(), 20);
    };

    expect((await download(app, 'image')).status).toBe(500);
    expect(errors).toHaveBeenCalledOnce();
  });

  it('should break off the response when S3 stops halfway', async () => {
    s3.sendBody = (response, body) => response.write(body.subarray(0, 500_000));

    const answer = await download(app, 'image');
    expect(answer.status).toBe(200);
    await expect(answer.arrayBuffer()).rejects.toThrow('terminated');

    await vi.waitFor(() => expect(s3.answering).toBe(0));
    expect(errors).toHaveBeenCalledOnce();
  });
});
