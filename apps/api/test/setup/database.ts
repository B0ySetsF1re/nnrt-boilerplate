import { Client } from 'pg';

import { ConfigService } from '../../src/config/index.js';

/** Runs statements on the Postgres that the tests use, for example to create a database. */
export async function runStatements(statements: string[]): Promise<void> {
  const config = new ConfigService();
  const client = new Client({
    host: config.getString('TYPEORM_HOST'),
    port: config.get<number>('TYPEORM_PORT'),
    user: config.getString('TYPEORM_USERNAME'),
    password: config.getString('TYPEORM_PASSWORD'),
    database: config.getString('TYPEORM_DATABASE'),
  });
  await client.connect();
  try {
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}
