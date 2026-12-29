import type { ModuleMetadata, Type } from '@nestjs/common';
import type { MulterOptions } from '@nestjs/platform-node/multer/interfaces/multer-options.interface.js';

/**
 * Limits for every upload, as Multer names them
 */
export type MultipartModuleOptions = Pick<MulterOptions, 'limits'>;

/**
 * [description]
 */
export interface MultipartOptionsFactory {
  /**
   * [description]
   */
  createMultipartOptions(): Promise<MultipartModuleOptions> | MultipartModuleOptions;
}

/**
 * [description]
 */
export interface MultipartModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  /**
   * [description]
   */
  useExisting?: Type<MultipartOptionsFactory>;

  /**
   * [description]
   */
  useClass?: Type<MultipartOptionsFactory>;

  /**
   * [description]
   */
  useFactory?: (...args: any[]) => Promise<MultipartModuleOptions> | MultipartModuleOptions;

  /**
   * [description]
   */
  inject?: any[];
}
