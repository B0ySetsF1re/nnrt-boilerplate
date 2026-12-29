import { readdirSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';

import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Res,
  UnauthorizedException,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { NestNodeApplication, NodeResponse } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { IsNotEmpty } from 'class-validator';
import { vi } from 'vitest';

import { configureApp, createAdapter } from '../../src/app.setup.js';
import { ConfigModule, ConfigService } from '../../src/config/index.js';
import {
  DEFAULT_STORAGE_LIMITS,
  MultipartModule,
  STORAGE_LIMITS,
  StorageService,
  UploadedFile,
  UseMultipartInterceptor,
  type StorageLimits,
} from '../../src/multipart/index.js';

import type { FakeS3 } from './fake-s3.util.js';

class SignedInGuard implements CanActivate {
  public canActivate(context: ExecutionContext): boolean {
    if (context.switchToHttp().getRequest().headers.authorization) return true;
    throw new UnauthorizedException();
  }
}

/** As in the files module. */
class CreateFileDto {
  @IsNotEmpty()
  public readonly file: UploadedFile;
}

@Controller('uploads')
class UploadsController {
  constructor(private readonly storageService: StorageService) {}

  @Post()
  @UseGuards(SignedInGuard)
  @UseMultipartInterceptor()
  public create(@Body() { file }: CreateFileDto) {
    return { file, isUploadedFile: file instanceof UploadedFile };
  }

  /** The body as the interceptor leaves it, without validation. */
  @Post('any')
  @UseMultipartInterceptor()
  public any(@Body() body: any) {
    return body;
  }

  @Get(':filename')
  public async download(
    @Res() res: NodeResponse,
    @Param('filename') filename: string,
    @Query('width') width?: string,
  ): Promise<void> {
    const resize = width && { width: Number(width) };
    await this.storageService.selectOne(res, { filename, mimetype: 'image/png' }, resize || {});
  }
}

export interface MultipartApp {
  readonly origin: string;
  /** The names of the stored files. */
  readonly stored: () => string[];
  /** How many files the app is storing or removing. It may answer before it is done with them. */
  readonly working: () => number;
  readonly clear: () => void;
  /** How many clients are connected. */
  readonly clients: () => Promise<number>;
  readonly close: () => Promise<void>;
}

/** An app with an upload route and a download route, configured like the real one. */
export async function startMultipartApp(
  driver: string,
  s3: FakeS3,
  limits: Partial<StorageLimits> = {},
): Promise<MultipartApp> {
  vi.stubEnv('STORE_DRIVER', driver);
  if (driver === 's3') {
    vi.stubEnv('S3_BUCKET', s3.bucket);
    vi.stubEnv('AWS_ENDPOINT_URL_S3', s3.endpoint);
    vi.stubEnv('AWS_REGION', 'us-east-1');
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'test');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'test');
  }
  const config = new ConfigService();
  const destination = config.getDest('STORE_DEST');
  rmSync(destination, { recursive: true, force: true });

  const module = await Test.createTestingModule({
    imports: [
      ConfigModule,
      MultipartModule.registerAsync({
        useFactory: (config: ConfigService) => ({
          limits: { fileSize: config.get<number>('STORE_FILE_SIZE') },
        }),
        inject: [ConfigService],
      }),
    ],
    controllers: [UploadsController],
  })
    .overrideProvider(STORAGE_LIMITS)
    .useValue({ ...DEFAULT_STORAGE_LIMITS, ...limits })
    .compile();
  const app = module.createNestApplication<NestNodeApplication>(createAdapter(config), {
    logger: false,
  });
  const working = countCalls(app.get(StorageService));
  await configureApp(app).listen(0, '127.0.0.1');

  const server: Server = app.getHttpServer();
  const stored = () => (driver === 's3' ? [...s3.objects.keys()] : readdirSync(destination));
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`,
    stored,
    working,
    clear: () => {
      if (driver === 's3') s3.objects.clear();
      else for (const name of stored()) rmSync(join(destination, name));
    },
    clients: () => promisify(server.getConnections.bind(server))(),
    close: async () => {
      // Clients that a test left waiting would keep it open.
      server.closeAllConnections();
      await app.close();
      vi.unstubAllEnvs();
    },
  };
}

/** Counts the calls that store or remove a file and haven't finished. */
function countCalls(storage: StorageService): () => number {
  let calls = 0;
  const count = <A extends unknown[], R>(call: (...args: A) => Promise<R>) => {
    return async (...args: A): Promise<R> => {
      calls++;
      try {
        return await call.apply(storage, args);
      } finally {
        calls--;
      }
    };
  };
  storage.createOne = count(storage.createOne);
  storage.deleteOne = count(storage.deleteOne);
  return () => calls;
}
