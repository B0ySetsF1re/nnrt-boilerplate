import { Test, type TestingModule } from '@nestjs/testing';
import { TerminusModule } from '@nestjs/terminus';
import { DataSource } from 'typeorm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { DatabaseModule } from './database/index.js';
import { ConfigModule } from './config/index.js';

import { AppController } from './app.controller.js';

describe('AppController', () => {
  let module: TestingModule;
  let controller: AppController;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [ConfigModule, TerminusModule, DatabaseModule],
      controllers: [AppController],
    })
      // The failing checks below would be logged.
      .setLogger({ log: vi.fn(), warn: vi.fn(), error: vi.fn() })
      .compile();

    controller = module.get<AppController>(AppController);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  afterAll(() => module.close());

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('Get status', () => {
    const healthy = {
      status: 'ok',
      info: {
        disk: { status: 'up' },
        memory_heap: { status: 'up' },
        memory_rss: { status: 'up' },
        database: { status: 'up' },
      },
      error: {},
      details: {
        disk: { status: 'up' },
        memory_heap: { status: 'up' },
        memory_rss: { status: 'up' },
        database: { status: 'up' },
      },
    };
    const down = { status: 'down' };
    const answerOf = (failed: Promise<unknown>) =>
      failed.then(
        () => expect.unreachable(),
        (error) => ({ status: error.getStatus(), response: error.getResponse() }),
      );
    /** Why a check failed must not be in it: everyone can ask for the status. */
    const failing = (name: string) => {
      const info = Object.fromEntries(
        Object.entries(healthy.info).filter(([check]) => check !== name),
      );
      const details = { ...healthy.details, [name]: down };
      return {
        status: 503,
        response: { status: 'error', info, error: { [name]: down }, details },
      };
    };

    it('status', async () => {
      const received = await controller.status();
      expect(received).toStrictEqual(healthy);
    });

    it('should report the disk as down when the upload folder is gone', async () => {
      vi.stubEnv('STORE_DEST', '/static_test/missing/');
      expect(await answerOf(controller.status())).toStrictEqual(failing('disk'));
    });

    // Nothing creates the folder then, and STORE_DEST may not even be set.
    it.each(['/static_test/missing/', ''])(
      'should not need an upload folder with s3: STORE_DEST=%j',
      async (destination) => {
        vi.stubEnv('STORE_DRIVER', 's3');
        vi.stubEnv('STORE_DEST', destination);
        expect(await controller.status()).toStrictEqual(healthy);
      },
    );

    it('should answer 503 while the database is down', async () => {
      vi.spyOn(module.get(DataSource), 'query').mockRejectedValue(new Error('down'));
      expect(await answerOf(controller.status())).toStrictEqual(failing('database'));
    });
  });

  describe('Get status/live', () => {
    it('should not ask the database', () => {
      const query = vi.spyOn(module.get(DataSource), 'query').mockRejectedValue(new Error('down'));
      expect(controller.live()).toStrictEqual({ status: 'ok' });
      expect(query).not.toHaveBeenCalled();
    });
  });
});
