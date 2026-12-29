# Adding tRPC

tRPC is not installed. These steps add a router to the API at `/api/trpc` and call it from a
server component, with the types going from the API to the web app and no build step in between.
They were tested on commit `fcf9546` of the starter, with `@trpc/server` and `@trpc/client` 11.37.2
and `zod` 4.6.7. The new files are given whole; where your code has moved on, adapt the changes.

`/api/v1` stays as it is. The load balancer already sends `/api/*` to the API, so deployment needs
no change beyond the line in the web `Dockerfile`.

## 1. Install

From the repository root:

```sh
npm install -w @repo/api @trpc/server@^11 zod@^4
npm install -w @repo/web @trpc/client@^11 @trpc/server@^11
```

The web app also needs the API package, for its types only. Add it by hand to
`apps/web/package.json` (`npm install` would write a version number, and the other workspace
packages use `*`):

```diff
   "devDependencies": {
+    "@repo/api": "*",
     "@tailwindcss/postcss": "^4.3.5",
```

And give the API package an export, in `apps/api/package.json`:

```diff
   "type": "module",
+  "exports": {
+    ".": {
+      "types": "./src/trpc/router.ts"
+    }
+  },
   "scripts": {
```

Then run `npm install` once more.

There is only a `types` condition, so `import type` works and a value import of `@repo/api` fails
the web build. The export points at the source, so the web app sees a changed router at once and no
declarations are generated.

## 2. API: new files

The web app's type check reads `router.ts` and `trpc.ts`, with its own, stricter compiler settings.
So these two must not import services, entities or Nest. A procedure gets what it needs through
`Context`, and the controller, which Nest can inject into, provides it.

### `apps/api/src/trpc/trpc.ts`

```ts
import type { UserDto } from '@repo/contracts';
import { UserRoleEnum } from '@repo/contracts';
import { TRPCError, initTRPC } from '@trpc/server';

// This folder is type-checked by the web app too, which only reads the router's type. Don't import
// services, entities or Nest here: the controller hands them in through `Context`.

export interface SessionUser {
  id: string;
  role: UserRoleEnum;
}

/** What procedures can use. `TrpcController` provides it for each request. */
export interface Context {
  user: SessionUser | null;
  pingDatabase(timeoutMs: number): Promise<'up' | 'down'>;
  findProfile(id: string): Promise<UserDto>;
}

const t = initTRPC.context<Context>().create({
  // As under /api/v1, the client learns nothing about an unexpected error.
  errorFormatter({ shape, error }) {
    if (error.code !== 'INTERNAL_SERVER_ERROR') return shape;
    return {
      ...shape,
      message: 'Internal server error',
      data: { ...shape.data, stack: undefined },
    };
  },
});

const HTTP_CODES: Record<number, TRPCError['code']> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
};

/** Nest services throw `HttpException`s, which tRPC alone would turn into 500s. */
const httpErrors = t.middleware(async ({ next }) => {
  const result = await next();
  // Not `result.ok`: the API's tsconfig has `strict` off, which can't narrow by it.
  if (!('error' in result)) return result;
  const cause = result.error.cause as (Error & { getStatus?: () => number }) | undefined;
  const code = HTTP_CODES[cause?.getStatus?.() ?? 0];
  if (cause && code) throw new TRPCError({ code, message: cause.message, cause });
  return result;
});

export const router = t.router;

export const publicProcedure = t.procedure.use(httpErrors);

export const protectedProcedure = publicProcedure.use(({ ctx, next }) => {
  if (!ctx.user) throw new TRPCError({ code: 'UNAUTHORIZED' });
  return next({ ctx: { user: ctx.user } });
});

export const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.user.role !== UserRoleEnum.ADMIN) throw new TRPCError({ code: 'FORBIDDEN' });
  return next();
});
```

### `apps/api/src/trpc/router.ts`

`database` is public and calls a health indicator. `me` needs a signed-in user and calls
`UsersService`.

```ts
import { z } from 'zod';

import { protectedProcedure, publicProcedure, router } from './trpc.js';

export const appRouter = router({
  database: publicProcedure
    .input(z.strictObject({ timeoutMs: z.number().int().min(1).max(5000) }))
    .query(({ ctx, input }) => ctx.pingDatabase(input.timeoutMs)),

  me: protectedProcedure.query(({ ctx }) => ctx.findProfile(ctx.user.id)),
});

/** The web app imports this, and only this, as `import type { AppRouter } from '@repo/api'`. */
export type AppRouter = typeof appRouter;
```

### `apps/api/src/trpc/optional-jwt.guard.ts`

```ts
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * Runs the same JWT strategy as `JwtAuthGuard`, but lets a request without a valid token through,
 * with no user. The protected procedures refuse it.
 */
@Injectable()
export class OptionalJwtGuard extends AuthGuard('jwt') {
  public handleRequest(error: Error, user: any): any {
    if (error && !(error instanceof UnauthorizedException)) throw error;
    return user || null;
  }
}
```

### `apps/api/src/trpc/trpc.controller.ts`

```ts
import type { IncomingMessage, ServerResponse } from 'node:http';

import { All, Controller, Logger, Req, Res, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { TypeOrmHealthIndicator } from '@nestjs/terminus';
import type { UserDto } from '@repo/contracts';
import { createHTTPHandler } from '@trpc/server/adapters/standalone';
import { instanceToPlain } from 'class-transformer';

import { UsersService } from '../modules/users/index.js';

import { OptionalJwtGuard } from './optional-jwt.guard.js';
import { appRouter } from './router.js';
import type { SessionUser } from './trpc.js';

type TrpcRequest = IncomingMessage & { user?: SessionUser | null };

/**
 * Serves the tRPC router. It is a controller, not a middleware, so that the app's rate limit covers
 * it. `configureApp` keeps the global prefix off this path.
 */
@ApiExcludeController()
@Controller('api/trpc')
export class TrpcController {
  private readonly logger = new Logger(TrpcController.name);

  private readonly handle: ReturnType<typeof createHTTPHandler>;

  constructor(users: UsersService, database: TypeOrmHealthIndicator) {
    this.handle = createHTTPHandler({
      router: appRouter,
      basePath: '/api/trpc/',
      // A batch of many calls would count as one request for the rate limit.
      allowBatching: false,
      // For a body that the app's parsers didn't read. Theirs have their own limits.
      maxBodySize: 1048576,
      createContext: ({ req }) => ({
        user: (req as TrpcRequest).user ?? null,
        pingDatabase: async (timeoutMs) => {
          const result = await database.pingCheck('database').withTimeout(timeoutMs);
          return result.database.status === 'down' ? 'down' : 'up';
        },
        findProfile: async (id) => {
          const user = await users.selectOne({ id }, { loadEagerRelations: true });
          // tRPC knows nothing of class-transformer. Without this, the answer carries `ppid`.
          return instanceToPlain(user) as UserDto;
        },
      }),
      // Nest's exception filters never see these.
      onError: ({ error, path }) => {
        if (error.code !== 'INTERNAL_SERVER_ERROR') return;
        this.logger.error(`${path}: ${error.message}`, error.cause?.stack ?? error.stack);
      },
    });
  }

  @All('*path')
  @UseGuards(OptionalJwtGuard)
  public serve(@Req() req: IncomingMessage, @Res() res: ServerResponse): void {
    this.handle(req, res);
  }
}
```

### `apps/api/src/trpc/trpc.module.ts`

```ts
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';

import { AuthModule } from '../modules/auth/index.js';
import { UsersModule } from '../modules/users/index.js';

import { TrpcController } from './trpc.controller.js';

@Module({
  // AuthModule registers the JWT strategy that the guard runs.
  imports: [AuthModule, UsersModule, TerminusModule],
  controllers: [TrpcController],
})
export class TrpcModule {}
```

## 3. API: changes

`apps/api/src/app.module.ts`:

```diff
 import { MultipartModule } from './multipart/index.js';
+import { TrpcModule } from './trpc/trpc.module.js';
```

```diff
     AuthModule,
+    TrpcModule,
   ],
```

`apps/api/src/app.setup.ts`, or the route would be `/api/v1/api/trpc`:

```diff
-  app.setGlobalPrefix(config.get<string>('PREFIX'));
+  // tRPC has its own path, /api/trpc.
+  app.setGlobalPrefix(config.get<string>('PREFIX'), { exclude: ['api/trpc/*path'] });
```

## 4. Web app

### `apps/web/lib/trpc.ts`

```ts
import 'server-only';

import type { AppRouter } from '@repo/api';
import { createTRPCClient, httpLink } from '@trpc/client';
import { headers } from 'next/headers';

const TIMEOUT_MS = 3000;

/** A tRPC client for the current request. Make one per request: it carries the visitor's address. */
export async function trpcClient() {
  // Read here, not when the app is built: one image runs in every environment.
  const apiUrl = process.env.API_URL?.replace(/\/+$/, '');
  if (!apiUrl) throw new Error('API_URL is not set');

  // The API limits requests per visitor, so it has to know who this one is for.
  const forwardedFor = (await headers()).get('x-forwarded-for');

  return createTRPCClient<AppRouter>({
    links: [
      httpLink({
        url: `${apiUrl}/api/trpc`,
        headers: forwardedFor === null ? {} : { 'x-forwarded-for': forwardedFor },
        fetch: (url, init) => {
          const timeout = AbortSignal.timeout(TIMEOUT_MS);
          const signal = init?.signal as AbortSignal | null | undefined;
          return fetch(url, {
            ...(init as RequestInit),
            cache: 'no-store',
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
            // A redirect would pass the visitor's address on to whatever host it names.
            redirect: 'manual',
          });
        },
      }),
    ],
  });
}

export async function getDatabaseStatus(): Promise<'up' | 'down' | 'unavailable'> {
  try {
    const client = await trpcClient();
    return await client.database.query({ timeoutMs: 1000 });
  } catch (error) {
    console.error('The API database check failed:', error);
    return 'unavailable';
  }
}
```

`apps/web/app/page.tsx`:

```diff
 import { getApiStatus } from '@/lib/api';
+import { getDatabaseStatus } from '@/lib/trpc';
```

```diff
-  const status = await getApiStatus();
+  const [status, database] = await Promise.all([getApiStatus(), getDatabaseStatus()]);
```

```diff
+        <dt>Database</dt>
+        <dd>
+          <span data-testid="database-status">{database}</span>
+        </dd>
         <dt>Docs</dt>
```

`apps/web/Dockerfile`, or `next build` in the image can't find the router's types:

```diff
 COPY apps/web apps/web
+# Types only: the web app's type check reads the router's.
+COPY apps/api/src/trpc apps/api/src/trpc
```

Only the build stage gets these files. The final image has no API code.

## 5. Test it

### `apps/api/src/trpc/trpc.spec.ts`

```ts
import type { AddressInfo } from 'node:net';

import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { UserRoleEnum } from '@repo/contracts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../app.module.js';
import { configureApp, createAdapter } from '../app.setup.js';
import { ConfigService } from '../config/index.js';

import { type Context, adminProcedure, router } from './trpc.js';

const LIMIT = 10;

// The tests run in the order written: the last one uses up the rate limit.
describe('/api/trpc', () => {
  let app: NestNodeApplication;
  let origin: string;

  const database = (input: unknown) =>
    fetch(`${origin}/api/trpc/database?input=${encodeURIComponent(JSON.stringify(input))}`);
  const me = (headers: Record<string, string> = {}) => fetch(`${origin}/api/trpc/me`, { headers });

  beforeAll(async () => {
    vi.stubEnv('THROTTLE_LIMIT', `${LIMIT}`);
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestNodeApplication>(createAdapter(new ConfigService()));
    await configureApp(app).listen(0, '127.0.0.1');
    origin = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });

  it('should answer a query', async () => {
    const response = await database({ timeoutMs: 1000 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ result: { data: 'up' } });
  });

  it('should refuse bad input', async () => {
    for (const input of [{ timeoutMs: '1000' }, { timeoutMs: 1000, extra: true }]) {
      const response = await database(input);
      expect(response.status).toBe(400);
      expect((await response.json()).error.data.code).toBe('BAD_REQUEST');
    }
  });

  it('should refuse a request without a valid token', async () => {
    expect((await me()).status).toBe(401);
    expect((await me({ authorization: 'Bearer nonsense' })).status).toBe(401);
  });

  it('should return the signed-in user, without ppid or password', async () => {
    const signUp = await fetch(`${origin}/api/v1/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        firstName: 'Ann',
        lastName: 'Lee',
        email: 'trpc@example.com',
        password: 'password1',
        role: 'USER',
      }),
    });
    const { data } = await signUp.json();

    const response = await me({ authorization: `Bearer ${data.token}` });
    const user = (await response.json()).result.data;
    expect(user).toMatchObject({ email: 'trpc@example.com', role: 'USER' });
    expect(user).not.toHaveProperty('ppid');
    expect(user).not.toHaveProperty('password');
  });

  // No procedure uses it yet, so this one has a router of its own.
  it('should let only admins use an adminProcedure', async () => {
    const admin = router({ secret: adminProcedure.query(() => 'secret') });
    const call = (role: UserRoleEnum) =>
      admin.createCaller({ user: { id: '1', role } } as Context).secret();

    await expect(call(UserRoleEnum.ADMIN)).resolves.toBe('secret');
    await expect(call(UserRoleEnum.USER)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('should count tRPC requests against the rate limit', async () => {
    const statuses: number[] = [];
    for (let i = 0; i <= LIMIT; i++) statuses.push((await database({ timeoutMs: 1000 })).status);
    expect(statuses.at(-1)).toBe(429);
  });
});
```

With Postgres running (`docker compose up -d --wait postgres`):

```sh
npm run typecheck && npm run lint && npm run format:check
npm test
npm run build
npm run test:e2e
```

Then `npm run dev`: http://localhost:3000 shows `Database up`, and in development the web app also
forwards this to the API:

```sh
curl 'http://localhost:3000/api/trpc/database?input=%7B%22timeoutMs%22%3A1000%7D'
# {"result":{"data":"up"}}
```

To see the type reach the web app, change `1000` to `'1000'` in `apps/web/lib/trpc.ts`:
`npm run typecheck` must fail. Change it back.

Last, try the images. They use the same ports, so stop `npm run dev` first:

```sh
docker compose --profile app up -d --build --wait
curl 'http://localhost:8080/api/trpc/database?input=%7B%22timeoutMs%22%3A1000%7D'
docker compose --profile app down -v
```

## What protects `/api/trpc`

Checked by sending requests.

| Protection                   | Applies?                        | Notes                                                                                                                                                    |
| ---------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Global rate limit            | Yes, because it is a controller | All procedures share one count per client, apart from the counts of the `/api/v1` routes. A middleware added with `app.use` would not be limited at all. |
| `JwtAuthGuard`               | No                              | `OptionalJwtGuard` reads the token and `protectedProcedure` refuses without a user. A procedure built on `publicProcedure` is open to everyone.          |
| `@UseRole`                   | No                              | Use `adminProcedure`, or check `ctx.user.role`.                                                                                                          |
| `ValidationPipe`             | No                              | Each procedure validates its own input. Without `.input()` it gets none; use `z.strictObject` to refuse unknown fields, as the pipe does.                |
| `ClassSerializerInterceptor` | No                              | Returning an entity sends `ppid` too. Return `instanceToPlain(entity)` or pick the fields.                                                               |
| `TransformInterceptor`       | No                              | Answers are tRPC's `{"result":{"data":…}}`, not `{error, data}`.                                                                                         |
| `HttpExceptionFilter`        | Only before the handler         | A rate limit (429) and a body refused by the app's parsers (400, 413) get the REST error shape. The tRPC client can't read that; it throws all the same. |
| helmet                       | Yes                             |                                                                                                                                                          |
| CORS                         | Yes                             | `CORS_ORIGIN` and `CORS_CREDENTIALS`, preflight included.                                                                                                |
| Compression                  | Yes                             |                                                                                                                                                          |
| 1 MiB JSON body limit        | Yes                             | Form-encoded bodies stop at 100 kB. `maxBodySize` limits what tRPC reads itself, such as `multipart/form-data`.                                          |
| Trusted-proxy client address | Yes                             | The rate limit counts by the address that `TRUST_PROXY_HOPS` gives.                                                                                      |
| Swagger                      | No                              | The routes are left out of the API docs.                                                                                                                 |

## Watch out

- **Batching is off**, because a batch is one request to the rate limit. Use `httpLink`, not
  `httpBatchLink`. If you turn batching on, set `maxBatchSize`.
- **Errors.** Services throw `HttpException`s; `trpc.ts` turns 400, 401, 403, 404 and 409 into the
  matching tRPC codes and the rest become 500. Add a code to `HTTP_CODES` if you need another. A
  500 tells the client nothing and is logged by the controller. Outside `NODE_ENV=production`,
  other errors carry a stack trace.
- **Dates** arrive as strings, as from the REST API. Type them as `string`, or add a transformer
  such as `superjson` to both ends.
- **`strict` is off in the API** and on in the web app. The API's own check is the looser one, so
  run the root `npm run typecheck`, which runs both.
- **A new workspace import in `router.ts` or `trpc.ts`** must also be available to the web image's
  build. Anything outside `apps/api/src/trpc` and `packages/contracts` needs its own `COPY` line.
- **Signed-in calls from the web app.** It has no sign-in yet. Once it has one, add
  `authorization: Bearer <token>` to the `headers` in `trpcClient`. Don't switch to cookies without
  adding protection against cross-site requests.

## Adding a procedure

1. Add it to `router.ts`, with `.input()` and `.query()` or `.mutation()`. Start from
   `protectedProcedure`, or `adminProcedure` for admins only. **`publicProcedure` is open to everyone
   on the internet**, without signing in.
2. Add what it needs to `Context` in `trpc.ts`, and provide that in `trpc.controller.ts`. A service
   from another module has to be exported by it and imported by `TrpcModule`.
3. In a server component, call `(await trpcClient()).name.query(input)` or `.mutate(input)`.
