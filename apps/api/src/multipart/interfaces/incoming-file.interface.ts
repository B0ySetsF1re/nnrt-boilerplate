import type { Readable } from 'node:stream';

/** One file of a multipart request while it is being received. */
export interface IncomingFile {
  /** `truncated` is set by the time the stream ends, if the file was over the size limit. */
  file: Readable & { truncated?: boolean };
  /** The name the client gave. */
  filename: string;
  encoding: string;
  mimetype: string;
}
