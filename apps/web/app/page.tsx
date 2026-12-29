import { connection } from 'next/server';

// An alias, because Turbopack can't find a .ts file through a relative import that ends in .js.
import { getApiStatus } from '@/lib/api';

export default async function HomePage() {
  // Never prerendered: the status is that of now, from the API_URL of where this runs.
  await connection();
  const status = await getApiStatus();

  return (
    <main className="mx-auto max-w-md px-6 py-16">
      <h1 className="text-2xl font-semibold">nnrt-boilerplate</h1>
      <p className="text-neutral-500 dark:text-neutral-400">Next.js · NestJS · Postgres</p>
      <dl className="mt-8 grid grid-cols-[6rem_1fr] gap-y-2">
        <dt>API</dt>
        <dd>
          <span data-testid="api-status">{status}</span>
        </dd>
        <dt>Docs</dt>
        <dd>
          <a className="underline" href="/api/docs">
            /api/docs
          </a>
        </dd>
      </dl>
    </main>
  );
}
