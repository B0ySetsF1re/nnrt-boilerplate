---
name: add-web-page
description: Adds a page to the Next.js web app in apps/web, with data from the API and a test. Use when a new route, screen or view is needed, or when an existing page needs data from an API endpoint.
---

# Add a web page

The example is `/health`, which lists the API's health checks. Read `apps/web/AGENTS.md` first, and in
`node_modules/next/dist/docs` the page about any Next feature that isn't shown here.

If the page needs an endpoint that doesn't exist, start with `.claude/skills/add-api-module/SKILL.md`. Types
that describe an answer and that both apps need belong in `packages/contracts`.

## 1. The test

Components have no test setup, so what can go wrong goes into a function in `lib`. `apps/web/lib/health.spec.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiFetch } from './api.js';
import { getHealthChecks } from './health.js';

vi.mock('./api.js', () => ({ apiFetch: vi.fn() }));
vi.mock('server-only', () => ({}));

afterEach(() => vi.restoreAllMocks());

describe('getHealthChecks', () => {
  it('lists every check', async () => {
    vi.mocked(apiFetch).mockResolvedValue({
      details: { database: { status: 'up' }, disk: { status: 'up' } },
    });

    await expect(getHealthChecks()).resolves.toEqual([
      { name: 'database', status: 'up' },
      { name: 'disk', status: 'up' },
    ]);
    expect(apiFetch).toHaveBeenCalledWith('/status');
  });

  it('is null when the API does not answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(apiFetch).mockRejectedValue(new Error('down'));

    await expect(getHealthChecks()).resolves.toBeNull();
  });
});
```

`npm test -w @repo/web` must fail now, because there is no `health.ts`.

## 2. The data

`apps/web/lib/health.ts`:

```ts
import 'server-only';

import { apiFetch } from './api';

interface Health {
  details: Record<string, { status: string }>;
}

/** The API's health checks, or null if it doesn't answer or isn't healthy. */
export async function getHealthChecks(): Promise<{ name: string; status: string }[] | null> {
  try {
    const { details } = await apiFetch<Health>('/status');
    return Object.entries(details).map(([name, { status }]) => ({ name, status }));
  } catch (error) {
    console.error('The API health check failed:', error);
    return null;
  }
}
```

Decide what the page shows when the API fails, and never let it answer 500 for that.

## 3. The page

The folder is the address: `apps/web/app/health/page.tsx` is `/health`.

```tsx
import type { Metadata } from 'next';
import { connection } from 'next/server';

import { getHealthChecks } from '@/lib/health';

export const metadata: Metadata = { title: 'Health' };

export default async function HealthPage() {
  // Per request. Without this, Next would render the page once, during the build.
  await connection();
  const checks = await getHealthChecks();

  return (
    <main className="mx-auto max-w-md px-6 py-16">
      <h1 className="text-2xl font-semibold">Health</h1>
      {checks ? (
        <ul className="mt-8">
          {checks.map(({ name, status }) => (
            <li key={name}>
              {name}: {status}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-8">The API is unavailable.</p>
      )}
    </main>
  );
}
```

- **A page for one item** is `app/notes/[id]/page.tsx`, typed `PageProps<'/notes/[id]'>`. `params` is a promise:
  `const { id } = await props.params`. Pass it on with `encodeURIComponent(id)`, and call `notFound()` from
  `next/navigation` when there is no such item.
- **Buttons, forms and state** need a small component of their own with `'use client'` at the top. It calls the
  API at `/api/v1/...`.
- **A path under `/api`** can't be a page: those requests go to the API.

## 4. Check

```sh
npm test -w @repo/web
npm run typecheck && npm run lint && npm run format:check
npm run build
```

In the list that the build prints, the page must have an `ƒ` (rendered per request) and not a `○`. Then start
`npm run dev`, open http://localhost:3000/health, and look at it once more with the API stopped.

If the page is part of what the project promises, add it to `SPEC.md`.
