import type { Readable } from 'node:stream';

import {
  AbortMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { Logger, NotFoundException } from '@nestjs/common';
import { ErrorTypeEnum } from '@repo/contracts';

import type { StorageLimits } from '../storage-limits.js';

import type { StorageDriver } from './storage-driver.js';

/**
 * Keeps files in an S3 bucket. The API needs s3:GetObject, s3:PutObject, s3:DeleteObject and
 * s3:AbortMultipartUpload on the objects, and s3:ListBucket on the bucket: without the last one S3
 * answers 403 instead of 404 for a missing file.
 */
export class S3Driver implements StorageDriver {
  private readonly logger = new Logger(S3Driver.name);
  private readonly client: S3Client;
  /**
   * Without a limit on silence, since S3 is silent too while the client of a download is slow.
   * StorageService sets the limits for those. Also keeps downloads from using up the connections
   * that everything else needs.
   */
  private readonly downloads: S3Client;

  constructor(
    private readonly bucket: string,
    private readonly limits: StorageLimits,
    config: S3ClientConfig = {},
  ) {
    const agent = { maxSockets: limits.connections };
    const shared = { connectionTimeout: limits.connectMs, httpAgent: agent, httpsAgent: agent };
    this.client = new S3Client({
      ...config,
      requestHandler: { ...shared, socketTimeout: limits.idleMs },
    });
    this.downloads = new S3Client({ ...config, requestHandler: { ...shared, socketTimeout: 0 } });
  }

  public async write(key: string, body: Readable, contentType: string): Promise<void> {
    const params = { ...this.object(key), Body: body, ContentType: contentType };
    // Its own clean-up would replace the error if it failed too.
    const upload = new Upload({ client: this.client, params, leavePartsOnError: true });
    try {
      await upload.done();
    } catch (error) {
      const UploadId = upload['uploadId'];
      if (UploadId) {
        await this.cleanUp(new AbortMultipartUploadCommand({ ...this.object(key), UploadId }));
      }
      // S3 may have stored the file although its answer got lost. Not so when the body failed,
      // since S3 never had all of it.
      if (!body.errored) await this.cleanUp(new DeleteObjectCommand(this.object(key)));
      throw error;
    }
  }

  public async read(key: string): Promise<Readable> {
    try {
      const command = new GetObjectCommand(this.object(key));
      const { Body } = await this.answerWithin(this.limits.idleMs, (options) =>
        this.downloads.send(command, options),
      );
      return Body as Readable;
    } catch (error) {
      // By name, since a missing bucket is a 404 too.
      if (error.name === 'NoSuchKey') throw new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);
      throw error;
    }
  }

  public async remove(key: string): Promise<void> {
    const exists = await this.exists(key);
    // Also when it doesn't exist. S3 answers a HEAD for a missing bucket like one for a missing
    // file, and only this tells them apart.
    await this.delete(key);
    if (!exists) throw new NotFoundException(ErrorTypeEnum.FILE_NOT_FOUND);
  }

  private async exists(key: string): Promise<boolean> {
    try {
      const command = new HeadObjectCommand(this.object(key));
      await this.answerWithin(this.limits.idleMs, (options) => this.client.send(command, options));
      return true;
    } catch (error) {
      if (error.name === 'NotFound') return false;
      throw error;
    }
  }

  private async delete(key: string): Promise<void> {
    const command = new DeleteObjectCommand(this.object(key));
    await this.answerWithin(this.limits.idleMs, (options) => this.client.send(command, options));
  }

  /** Never fails, and not for long: the caller is waiting to hear why the upload failed. */
  private async cleanUp(command: AbortMultipartUploadCommand | DeleteObjectCommand): Promise<void> {
    try {
      await this.answerWithin(this.limits.connectMs, (options) =>
        this.client.send(command as DeleteObjectCommand, options),
      );
    } catch (error) {
      this.logger.error(`Could not remove ${command.input.Key}: ${error}`);
    }
  }

  /**
   * Counts retries and the text of an error, which the client's own limits don't. A body that is
   * handed on is not limited.
   */
  private async answerWithin<T>(
    ms: number,
    send: (options: { abortSignal: AbortSignal }) => Promise<T>,
  ): Promise<T> {
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), ms);
    try {
      return await send({ abortSignal: deadline.signal });
    } catch (error) {
      throw deadline.signal.aborted ? new Error(`S3 did not answer within ${ms} ms`) : error;
    } finally {
      clearTimeout(timer);
    }
  }

  private object(key: string) {
    return { Bucket: this.bucket, Key: key };
  }
}
