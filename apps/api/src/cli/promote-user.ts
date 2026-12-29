import { UserRoleEnum } from '@repo/contracts';
import { DataSource } from 'typeorm';

import { ConfigService } from '../config/index.js';
import { dataSourceOptions } from '../database/options.js';
import { UserEntity } from '../modules/users/entities/index.js';

/** Makes an existing user an admin. Tokens they already have keep working, now as an admin. */
export async function promoteUser(ds: DataSource, email: string): Promise<void> {
  const { affected } = await ds
    .getRepository(UserEntity)
    .update({ email }, { role: UserRoleEnum.ADMIN });
  if (!affected) throw new Error(`User ${email} not found`);
}

/**
 * Only connects, updates and disconnects. This also runs in deployed containers, so it must not
 * use `prepareDatabase`, which can drop, sync, migrate or add the sample admin.
 * @return The exit code
 */
export async function main([email]: string[]): Promise<number> {
  try {
    if (!email) throw new Error('Usage: npm run user:promote -w @repo/api -- <email>');

    const ds = await new DataSource(dataSourceOptions(new ConfigService())).initialize();
    try {
      await promoteUser(ds, email);
    } finally {
      await ds.destroy();
    }
    console.log(`User ${email} is now an admin`);
    return 0;
  } catch (error) {
    // A refused connection has no message.
    console.error(error.message || error);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
