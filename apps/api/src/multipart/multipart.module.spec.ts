import type { DynamicModule } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { MULTIPART_MODULE_OPTIONS } from './multipart.constants.js';
import { MultipartModule } from './multipart.module.js';

describe('MultipartModule', () => {
  const defaultExpect = (dynamicModule: DynamicModule, include: any, length: number) => {
    expect(dynamicModule.exports).toContain(MULTIPART_MODULE_OPTIONS);
    expect(dynamicModule.providers).toHaveLength(length);
    expect(dynamicModule.imports).toBeUndefined();
  };

  describe('register', () => {
    it('should provide an options', () => {
      const options: any = { test: 'test' };
      const dynamicModule = MultipartModule.register(options);
      defaultExpect(dynamicModule, MULTIPART_MODULE_OPTIONS, 4);
      expect(dynamicModule.providers).toContainEqual({
        provide: MULTIPART_MODULE_OPTIONS,
        useValue: options,
      });
    });

    it('should provide without options', () => {
      const dynamicModule = MultipartModule.register();
      defaultExpect(dynamicModule, MULTIPART_MODULE_OPTIONS, 4);
      expect(dynamicModule.providers).toContainEqual({
        provide: MULTIPART_MODULE_OPTIONS,
        useValue: {},
      });
    });
  });

  describe('register async', () => {
    describe('useFactory', () => {
      it('should provide an options', () => {
        const options: any = {};
        const asyncOptions = { useFactory: () => options };
        const dynamicModule = MultipartModule.registerAsync(asyncOptions);
        defaultExpect(dynamicModule, MULTIPART_MODULE_OPTIONS, 4);
        expect(dynamicModule.providers).toContainEqual({
          provide: MULTIPART_MODULE_OPTIONS,
          useFactory: asyncOptions.useFactory,
          inject: [],
        });
      });
    });

    describe('useExisting', () => {
      it('should provide an options', () => {
        const asyncOptions: any = { useExisting: Object };
        const dynamicModule = MultipartModule.registerAsync(asyncOptions);
        defaultExpect(dynamicModule, MULTIPART_MODULE_OPTIONS, 4);
      });
    });

    describe('useClass', () => {
      it('should provide an options', () => {
        const asyncOptions: any = { useClass: Object };
        const dynamicModule = MultipartModule.registerAsync(asyncOptions);
        defaultExpect(dynamicModule, MULTIPART_MODULE_OPTIONS, 5);
      });

      it('provider should call "createMultipartOptions"', async () => {
        const asyncOptions: any = { useClass: Object };
        const dynamicModule: any = MultipartModule.registerAsync(asyncOptions);
        const optionsFactory = { createMultipartOptions: vi.fn() };
        await dynamicModule.providers[0].useFactory(optionsFactory);
        expect(optionsFactory.createMultipartOptions).toHaveBeenCalled();
      });
    });
  });
});
