export interface StorageLimits {
  /** Connections to S3 at once. Every download holds one for as long as its client takes to read. */
  readonly connections: number;
  /** How long S3 may take to accept a connection, in milliseconds. */
  readonly connectMs: number;
  /** How long S3, or the client of a download, may make no progress, in milliseconds. */
  readonly idleMs: number;
}

export const STORAGE_LIMITS: unique symbol = Symbol('STORAGE_LIMITS');

export const DEFAULT_STORAGE_LIMITS: StorageLimits = {
  connections: 500,
  connectMs: 5_000,
  idleMs: 30_000,
};
