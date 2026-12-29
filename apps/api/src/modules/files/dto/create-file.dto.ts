import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty } from 'class-validator';

import { UploadedFile } from '../../../multipart/index.js';

/**
 * [description]
 */
export class CreateFileDto {
  /**
   * The stored file, put on the body by the multipart interceptor.
   *
   * Anything else in this field was written by the client. Text fields such as `file[filename]`
   * would even become an UploadedFile here, one that names a file of somebody else
   */
  @Transform(({ value, obj }) => (obj.file instanceof UploadedFile ? value : undefined), {
    toClassOnly: true,
  })
  @IsNotEmpty()
  @ApiProperty({
    type: String,
    format: 'binary',
    description: 'multipart file field',
  })
  public readonly file: UploadedFile;
}
