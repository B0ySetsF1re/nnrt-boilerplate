import { UseInterceptors } from '@nestjs/common';
import { ApiConsumes } from '@nestjs/swagger';

import { FileInterceptor } from '../interceptors/index.js';

/**
 * [description]
 */
export const UseMultipartInterceptor =
  () =>
  /**
   * [description]
   * @param target      [description]
   * @param key         [description]
   * @param descriptor  [description]
   * @return void       [description]
   */
  (target: object, key?: string | symbol, descriptor?: TypedPropertyDescriptor<any>): void => {
    ApiConsumes('multipart/form-data')(target, key, descriptor);
    UseInterceptors(FileInterceptor)(target, key, descriptor);
  };
