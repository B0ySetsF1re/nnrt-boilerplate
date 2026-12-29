import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buffer } from 'node:stream/consumers';

import type { S3ClientConfig } from '@aws-sdk/client-s3';

const BUCKET = 'uploads';

/** With `stalls`, S3 goes silent in the middle of the error. */
type Failure = { status: number; code: string; stalls?: boolean };

/** The part of S3 that the driver uses, in memory, for the real client with path-style addresses. */
export class FakeS3 {
  public readonly bucket = BUCKET;
  public readonly objects = new Map<string, { body: Buffer; type: string }>();
  /** Multipart uploads neither completed nor aborted. S3 charges for their parts. */
  public readonly openUploads = new Map<string, Map<number, Buffer>>();
  public readonly requests: string[] = [];
  /** Answers with an S3 error instead, for the requests it returns one for. */
  public failure: (request: string) => Failure | undefined = () => undefined;
  /** Takes requests and never answers. */
  public silent = false;
  /** Replaces the answer to a stored object. */
  public answerPut = (response: ServerResponse): unknown => response.end();
  /** Replaces the sending of an object's bytes. */
  public sendBody = (response: ServerResponse, body: Buffer): unknown => response.end(body);
  /** Answers that are begun and neither finished nor given up. */
  public answering = 0;
  public config: S3ClientConfig;

  private readonly server = createServer((request, response) => {
    this.answering++;
    response.once('close', () => this.answering--);
    this.handle(request, response).catch((error) => response.destroy(error));
  });

  public get endpoint(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  public async start(): Promise<this> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.config = {
      region: 'us-east-1',
      endpoint: this.endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
      maxAttempts: 1,
    };
    return this;
  }

  public reset(): void {
    this.objects.clear();
    this.openUploads.clear();
    this.requests.length = 0;
    this.failure = () => undefined;
    this.silent = false;
    this.answerPut = (response) => response.end();
    this.sendBody = (response, body) => response.end(body);
  }

  public async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { pathname, searchParams } = new URL(request.url, this.endpoint);
    const [, bucket, ...rest] = pathname.split('/');
    const key = decodeURIComponent(rest.join('/'));
    const name = `${request.method} ${key}`;
    const body = await buffer(request);
    this.requests.push(name);
    if (this.silent) return;

    const fail = ({ status, code, stalls }: Failure): void => {
      response.writeHead(status, { 'content-type': 'application/xml' });
      if (stalls) return void response.write('<Error>');
      // S3 sends no body for HEAD, so there the client only learns the status.
      response.end(
        request.method === 'HEAD' ? undefined : `<Error><Code>${code}</Code><Message/></Error>`,
      );
    };
    const failure = this.failure(name);
    if (failure) return fail(failure);
    if (bucket !== BUCKET) return fail({ status: 404, code: 'NoSuchBucket' });

    const uploadId = searchParams.get('uploadId');
    const xml = (text: string) => response.end(`<?xml version="1.0"?>${text}`);

    if (request.method === 'POST' && searchParams.has('uploads')) {
      const id = randomUUID();
      this.openUploads.set(id, new Map());
      this.objects.delete(key);
      xml(
        `<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`,
      );
    } else if (request.method === 'PUT' && uploadId) {
      this.openUploads.get(uploadId).set(Number(searchParams.get('partNumber')), body);
      response.setHeader('etag', '"part"').end();
    } else if (request.method === 'POST' && uploadId) {
      const parts = [...this.openUploads.get(uploadId)].sort(([a], [b]) => a - b);
      this.openUploads.delete(uploadId);
      this.objects.set(key, { body: Buffer.concat(parts.map(([, part]) => part)), type: '' });
      xml('<CompleteMultipartUploadResult></CompleteMultipartUploadResult>');
    } else if (request.method === 'DELETE' && uploadId) {
      this.openUploads.delete(uploadId);
      response.writeHead(204).end();
    } else if (request.method === 'PUT') {
      this.objects.set(key, { body, type: request.headers['content-type'] });
      this.answerPut(response.setHeader('etag', '"object"'));
    } else if (request.method === 'DELETE') {
      // As S3 does, whether the object exists or not.
      this.objects.delete(key);
      response.writeHead(204).end();
    } else {
      const object = this.objects.get(key);
      if (!object) return fail({ status: 404, code: 'NoSuchKey' });
      response.writeHead(200, {
        'content-type': object.type,
        'content-length': object.body.length,
      });
      if (request.method === 'HEAD') response.end();
      else this.sendBody(response, object.body);
    }
  }
}
