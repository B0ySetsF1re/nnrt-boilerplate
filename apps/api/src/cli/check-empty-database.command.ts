import { Client } from 'pg';

import { ConfigService } from '../config/index.js';
import { dataSourceOptions } from '../database/options.js';

/** What someone made in the database. Not what belongs to Postgres or to an extension. */
const CONTENTS = `
  WITH namespaces AS (
    SELECT oid, nspname FROM pg_namespace
    WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'
  ), found AS (
    SELECT 'pg_namespace'::regclass AS catalog, oid, nspname AS name FROM namespaces WHERE nspname <> 'public'
    UNION ALL
    SELECT 'pg_class'::regclass, oid, relname FROM pg_class
    WHERE relnamespace IN (SELECT oid FROM namespaces) AND relkind NOT IN ('i', 'I')
    UNION ALL
    SELECT 'pg_type'::regclass, oid, typname FROM pg_type
    WHERE typnamespace IN (SELECT oid FROM namespaces) AND typtype IN ('d', 'e', 'r')
    UNION ALL
    SELECT 'pg_proc'::regclass, oid, proname FROM pg_proc WHERE pronamespace IN (SELECT oid FROM namespaces)
  )
  SELECT name FROM found
  WHERE NOT EXISTS (
    SELECT FROM pg_depend WHERE classid = catalog AND objid = found.oid AND deptype = 'e'
  )
  ORDER BY name LIMIT 5`;

/**
 * For `db:check`, which runs migrations and so must not be pointed at a database in use. This only
 * reads. It doesn't connect with TypeORM, because that adds an extension as soon as it connects.
 * @return The exit code
 */
export async function main(): Promise<number> {
  try {
    const { host, port, username, password, database, ssl } = dataSourceOptions(
      new ConfigService(),
    ) as Record<string, any>;
    const client = new Client({
      host,
      port,
      user: username,
      password,
      database,
      ssl,
      connectionTimeoutMillis: 10_000,
    });
    await client.connect();
    try {
      const { rows } = await client.query<{ name: string }>(CONTENTS);
      if (!rows.length) return 0;
      const names = rows.map(({ name }) => name).join(', ');
      throw new Error(`Database ${database} on ${host} is not empty, it has: ${names}`);
    } finally {
      await client.end();
    }
  } catch (error) {
    // A refused connection has no message.
    console.error(error.message || error);
    return 1;
  }
}
