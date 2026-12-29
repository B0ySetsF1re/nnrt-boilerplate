import type { Readable } from 'node:stream';

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { NotFoundException } from '@nestjs/common';
import { ErrorTypeEnum } from '@repo/contracts';

import type { StorageDriver } from './storage-driver.js';

/**
 * Keeps files in an S3 bucket. The API needs s3:GetObject, s3:PutObject, s3:DeleteObject and
 * s3:AbortMultipartUpload on the objects, and s3:ListBucket on the bucket: without the last one S3
 * answers 403 instead of 404 for a missing file.
 */
export class S3Driver implements StorageDriver {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
  ) {}

  public async write(key: string, body: Readable, contentType: string): Promise<void> {
    const params = { ...this.object(key), Body: body, ContentType: contentType };
    try {
      await new Upload({ client: this.client, params }).done();
    } catch (error) {
      // S3 may have stored the file although its answer got lost. Not so when the body failed,
      // since S3 never had all of it.
      if (!body.errored) await this.delete(key).catch(() => undefined);
      throw error;
    }
  }

  public async read(key: string): Promise<Readable> {
    try {
      const { Body } = await this.client.send(new GetObjectCommand(this.object(key)));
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
      await this.client.send(new HeadObjectCommand(this.object(key)));
      return true;
    } catch (error) {
      if (error.name === 'NotFound') return false;
      throw error;
    }
  }

  private async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand(this.object(key)));
  }

  private object(key: string) {
    return { Bucket: this.bucket, Key: key };
  }
}
