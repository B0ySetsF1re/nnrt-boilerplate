# What this project does

The behaviour as it is today, for people and agents who change it. When you change something described
here, change this file in the same commit.

- [The two apps](#the-two-apps)
- [API: what every endpoint shares](#api-what-every-endpoint-shares)
- [Endpoints](#endpoints)
- [Signing in](#signing-in)
- [Lists and columns](#lists-and-columns)
- [Files](#files)
- [Data model](#data-model)
- [Database on start](#database-on-start)
- [Settings](#settings)
- [Oddities](#oddities)
- [Not included](#not-included)
- [Before production](#before-production)

## The two apps

**API** (`apps/api`): users, sign-in and image uploads, under `/api/v1`.

**Web app** (`apps/web`): one page, `/`, that shows whether the API answers: `ok` or `unavailable`. It
asks `/api/v1/status` for every visit. The page answers 200 either way. A 429 from the API counts as `ok`.
`/healthz` answers `ok` without asking the API.

The browser sees one address. Requests to `/api/*` go to the API and all others to the web app: Next does
that in development, the load balancer when deployed.

## API: what every endpoint shares

**Success:** `{ "error": "Ok", "data": ... }`, or `"Created"` with status 201. A download is the plain file.

**Error:** `{ "error": "Not Found", "statusCode": 404, "message": ["USER_NOT_FOUND"] }`. `message` is always
a list: validation errors as sentences, or a code from `ErrorTypeEnum` in `packages/contracts/src/index.ts`.
Exceptions to that:

| When                                | Answer                                                               |
| ----------------------------------- | -------------------------------------------------------------------- |
| Too many requests                   | 429, no `error`, `message` is `["Too Many Requests"]`, `retry-after` |
| JSON body over 1 MiB                | 413, no `error`, `message` is `["request entity too large"]`         |
| Upload that isn't multipart         | 406, `message` is text, not a list                                   |
| File type not allowed               | 415, no `error`                                                      |
| Unexpected error                    | 500, `{ "statusCode": 500, "message": "Internal server error" }`     |
| `/status` when the database is down | 503, `error` is an object that names the failed check                |

**Database down:** every endpoint that needs it answers 503 `SERVICE_UNAVAILABLE`, sign-in and all endpoints
that need a token included. The cause is logged. A request waits at most 10 seconds for a connection, also when all are in use. If the database's host
vanishes without closing the open connections, requests on those can hang longer.

**Validation:** unknown fields in a body or query are refused with 400. Text is converted to the type that
is expected.

**Rate limit:** 100 requests in 60 seconds, for each visitor and each route, counted in memory by each API
container. `/status/live` and `/api/docs` aren't limited.

**Swagger:** `/api/docs`, and `/api/docs-json`, where `SWAGGER_MODULE` is on.

## Endpoints

All under `/api/v1`. "User" means any signed-in user, admins included. Without a valid token they answer 401,
and admin endpoints 403 `AUTH_FORBIDDEN` for other users.

| Endpoint                  | Who    | What                                                                                    |
| ------------------------- | ------ | --------------------------------------------------------------------------------------- |
| `POST /auth/signup`       | anyone | New account and its token. `role` must be sent and be `USER`. 409 if the email is taken |
| `POST /auth/signin`       | anyone | `{ expiresIn, token, role }`, status 201. 401 `AUTH_INCORRECT_CREDENTIALS`              |
| `GET /auth/profile`       | user   | Own account                                                                             |
| `PATCH /auth/profile`     | user   | Change own name, email, password, cover. Not the role                                   |
| `DELETE /auth/profile`    | user   | Delete own account                                                                      |
| `POST /users`             | admin  | New user with any role                                                                  |
| `GET /users`              | admin  | List, `?fullName=` searches in first and last name                                      |
| `GET /users/:id`          | user   | **Any** user, email included                                                            |
| `PATCH /users/:id`        | admin  | Change a user, role included                                                            |
| `DELETE /users/:id`       | admin  | Delete a user                                                                           |
| `POST /files`             | user   | Upload one image, in the multipart field `file`                                         |
| `GET /files`              | user   | List of own files                                                                       |
| `GET /files/:id`          | user   | Own file's data. 404 for somebody else's                                                |
| `DELETE /files/:id`       | user   | Delete own file                                                                         |
| `GET /files/download/:id` | anyone | The image. `?width=` and `?height=` make it smaller, never larger                       |
| `GET /status`             | anyone | State of disk, memory and database. 503 if one fails                                    |
| `GET /status/live`        | anyone | Only that the process answers. The health check of the containers                       |

Deleting answers with what was deleted, without its `id`.

## Signing in

Send the token as `Authorization: Bearer <token>`. It lasts `PASSPORT_EXPIRES` seconds, a day when deployed
and forever locally.

- **A changed password ends all tokens** of that user, also when the new one is the same. They then answer 401
  `AUTH_UNAUTHORIZED`, like tokens of a deleted user. Others that aren't valid answer `AUTH_INVALID_TOKEN`.
- A changed role applies at once, to existing tokens too.
- Passwords have 8 to 64 characters and are stored as bcrypt hashes. The hash never leaves the API: it
  isn't selected by default, `select=password` is ignored, and nothing is sorted by it. `GET /users?asc=password` answers
  404 `USERS_NOT_FOUND`.
- Emails are compared exactly, capital letters included.

A deployed environment starts without an admin. `npm run user:promote -w @repo/api -- <email>` makes one of an
existing user; [docs/aws-setup.md](docs/aws-setup.md#5-the-first-admin) shows how to run it on AWS.

## Lists and columns

`GET /users` and `GET /files` take `page` (from 1), `take` (1 to 100, default 50), `asc` and `desc`, and answer
`{ "result": [...], "total": 123 }`.

These two and `GET /users/:id`, `GET /files/:id` and `GET /auth/profile` also take:

- `select`: only these columns, for example `?select=id&select=email`. A user's `cover` is then left out.
- `eager`: `false` leaves out `cover`. The default is `true`. Files have nothing to leave out.
- `cache`: for how many milliseconds the database's answer is kept and used again for the same request, so it can be out
  of date. The default is not at all.

**The two sort differently.** `/users` keeps the old behaviour for existing clients:

|                                            | `/users`                                                | `/files`                   |
| ------------------------------------------ | ------------------------------------------------------- | -------------------------- |
| Without `asc`, `desc`                      | by id, descending                                       | upload order, oldest first |
| Only `desc`                                | ignored: still by id                                    | works                      |
| Unknown column to sort                     | 500                                                     | 400                        |
| Sorting by a column that isn't in `select` | 404 `USERS_NOT_FOUND`, also for a `select` without `id` | works                      |

An unknown column in `select` answers 500 in both. `GET /files?title=` is refused with 400: there is no search
by title, although `SelectFilesDto` in the code looks like it.

## Files

- **Allowed:** JPEG and PNG up to 5,000,000 bytes, one per request. Only the type that the client names is
  checked, not the content.
- **Refused:** 415 for another type, 413 when too large, 409 `FILE_ALREADY_EXIST` for an empty file, 400 for a
  missing file or an extra field.
- **Stored** on disk locally, in S3 when deployed, under a random name.
- **Downloads are public.** Whoever has the id can download the file.
- **The answer to an upload** also has `owner`, with the user's `id` and `role`. Other answers about files don't.
- `fileSize` is text in the JSON, since the column is a `bigint`.

## Data model

**`users`:** `id` (uuid), `role` (`ADMIN` or `USER`), `firstName`, `lastName` (up to 32), `email` (up to 320,
unique), `password` (hash), `ppid` (a hash that ties tokens to the password; never in an answer), `createdAt`,
`updatedAt`.

**`files`:** `id` (uuid), `ownerId` (deleted with the user), `title` (the original name), `filename` (the
random one), `fileSize`, `mimetype`, `encoding`, `extname`, `createdAt`, `updatedAt`. No answer about a file has
its download address, `<CDN>/<id>`. Only a user's `cover` is one.

A user has many files. One of them is shown as `cover`, see [Oddities](#oddities).

With `TYPEORM_CACHE` on there is a third table, `query-result-cache`.

## Database on start

The API prepares its database every time it starts, in this order:

|              | Drop everything | Tables follow the entities | Run migrations | Sample admin |
| ------------ | --------------- | -------------------------- | -------------- | ------------ |
| Local, tests | yes             | yes                        | no             | yes          |
| Deployed dev | no              | yes                        | no             | no           |
| Production   | no              | no                         | yes            | no           |

**So every local start or reload empties the database.** Two things keep that away from another project's Postgres on
the same machine: ours is only published on `127.0.0.1`, which fails if the port is taken there, and the
database has a name of its own, `nnrt_local`. The sample admin is `example@e.mail` with the password
`password`.

The API refuses to start with a dangerous combination, whatever the settings say:

- Drop is only allowed locally, and only there is a sample admin made. Local means that `NODE_ENV` is exactly
  `development` or `test`, and `DEPLOY_ENV` isn't set.
- Tables follow the entities only locally or with `DEPLOY_ENV=dev`.
- That and migrations can't both be on.

Several containers that start together wait for each other, and say so in the log.

This starter has no migrations, so **production can't be deployed yet**: `CD` stops at "Check migrations".
[docs/new-project.md](docs/new-project.md#switch-to-migrations) has the switch.

## Settings

Environment variables win over the file `apps/api/.env.<NODE_ENV>`. Locally that is `.env.development`, which
`npm run dev` copies from `.env.example` when it is missing; git ignores it. `.env.test` is committed and holds no
secrets. Deployed values are in `infra/ecs.tf`, and secrets in AWS Secrets Manager: see
[docs/secrets.md](docs/secrets.md). The API doesn't start if a secret in `apps/api/src/config/app-secrets.ts` is missing or
wrong. The starter has none there.

| API                                                                    | Local                                         | Deployed                    | What                                                                        |
| ---------------------------------------------------------------------- | --------------------------------------------- | --------------------------- | --------------------------------------------------------------------------- |
| `NODE_ENV`                                                             | `development`, `test`                         | `production`                | Chooses the `.env` file                                                     |
| `DEPLOY_ENV`                                                           | not set                                       | `dev` or `prod`             | Which environment this is                                                   |
| `HOST`, `PORT`                                                         | `0.0.0.0`, `8080`                             | same                        | Where it listens                                                            |
| `PREFIX`                                                               | `/api/v1`                                     | same                        | Start of every path                                                         |
| `TRUST_PROXY_HOPS`                                                     | `0`                                           | `2`                         | Proxies in front. With a wrong number, visitors share or fake addresses     |
| `APP_VERSION`                                                          | `dev`                                         | the commit                  | Shown in Swagger                                                            |
| `CDN`                                                                  | `http://localhost:8080/api/v1/files/download` | the site's address          | Start of the address in `cover`                                             |
| `THROTTLE_TTL`, `THROTTLE_LIMIT`                                       | `60`, `100`                                   | same                        | Rate limit: seconds and requests. The API doesn't start with invalid values |
| `CORS_ORIGIN`, `CORS_CREDENTIALS`                                      | `["http://localhost:8080"]`, `true`           | the site, `true`            | Other sites that may call the API from a browser                            |
| `SWAGGER_MODULE`                                                       | `true`                                        | dev `true`, prod `false`    | `/api/docs`                                                                 |
| `PASSPORT_SECRET`                                                      | `some-secret`                                 | generated                   | Signs the tokens. Secret                                                    |
| `PASSPORT_EXPIRES`                                                     | `0`, never                                    | `86400`                     | How long tokens last, in seconds                                            |
| `PASSPORT_STRATEGY`                                                    | `jwt`                                         | not set                     | Nothing reads it                                                            |
| `STORE_DRIVER`                                                         | `local`                                       | `s3`                        | Where uploads go                                                            |
| `STORE_DEST`                                                           | `/static/`                                    | not set                     | Folder in `apps/api`, for `local`                                           |
| `S3_BUCKET`, `AWS_REGION`                                              | not set                                       | set                         | For `s3`                                                                    |
| `STORE_FILE_SIZE`                                                      | `5e6`                                         | `5000000`                   | Largest upload, in bytes                                                    |
| `STORE_MIME_TYPE`                                                      | JPEG, PNG                                     | same                        | Allowed types, as a JSON list                                               |
| `TYPEORM_TYPE`                                                         | `postgres`                                    | same                        |                                                                             |
| `TYPEORM_HOST`, `TYPEORM_PORT`, `TYPEORM_DATABASE`, `TYPEORM_USERNAME` | `127.0.0.1`, `5432`, `nnrt_local`, `postgres` | RDS                         | Local: the Postgres of `docker-compose.yaml`                                |
| `TYPEORM_PASSWORD`                                                     | `postgres`                                    | generated                   | Secret                                                                      |
| `TYPEORM_SSL`, `TYPEORM_SSL_CA`                                        | `false`                                       | `true`, a file in the image | Encrypted connection, and the certificate it must match                     |
| `TYPEORM_CACHE`                                                        | `true`                                        | same                        | Allows `?cache=` in requests                                                |
| `TYPEORM_LOGGING`                                                      | `all`                                         | `false`                     | Logs SQL **with its values**, password hashes included                      |
| `TYPEORM_DROP_SCHEMA`                                                  | `true`                                        | `false`                     | See above                                                                   |
| `TYPEORM_SYNCHRONIZE`                                                  | `true`                                        | dev `true`, prod `false`    | Tables follow the entities                                                  |
| `TYPEORM_MIGRATIONS_RUN`                                               | `false`                                       | the opposite                | Run migrations                                                              |

| Web app              | Local                   | Deployed                           | What                                          |
| -------------------- | ----------------------- | ---------------------------------- | --------------------------------------------- |
| `API_URL`            | `http://localhost:8080` | the API's private name             | Where the server finds the API                |
| `KEEP_ALIVE_TIMEOUT` | not set                 | 5 seconds over the load balancer's | How long an idle connection stays open, in ms |

For the containers on your machine: `POSTGRES_PORT` (5432), `API_PORT` (8080) and `WEB_PORT` (3000) in
`docker-compose.yaml`, and `SMOKE_POSTGRES_PORT`, `SMOKE_API_PORT` and `SMOKE_WEB_PORT` for `scripts/smoke.sh`.

## Oddities

Kept from the first version, because clients may rely on them or because fixing them has a price:

- **`cover` isn't stored.** It is found through the file's owner, so a user with several files gets one of them,
  not necessarily the one that was set. A user with files has a cover without setting any. `cover: null` changes
  nothing. A real column would break the sample admin's migration, which stays as it is.
- **Downloads are public** and `GET /users/:id` shows any user to any signed-in user.
- **`/users` and `/files` sort differently**, see [Lists and columns](#lists-and-columns).
- **Some files stay in storage without a row:** all files of a deleted user, and a file whose removal from storage
  failed. The second is logged, and the request still succeeds.
- **Database errors in some queries look like "not found", "already exists" or wrong credentials**, unless the
  database can't be reached (503). The log has the real cause, without any values.

## Not included

A sign-in page, confirming an email address, resetting a password, automatic scaling, alarms, a web application
firewall, and tRPC ([docs/trpc.md](docs/trpc.md) has the steps).

## Before production

- [ ] The project has migrations, see [docs/new-project.md](docs/new-project.md#switch-to-migrations).
- [ ] The names are changed: the first part of [docs/new-project.md](docs/new-project.md).
- [ ] Public downloads and `GET /users/:id` are fine for this project, or changed.
- [ ] Anyone may sign up, or `POST /auth/signup` is removed.
- [ ] Only `master` can deploy to the GitHub environment `prod`, see
      [docs/aws-setup.md](docs/aws-setup.md#3-github).
- [ ] `master` only takes changes that passed `CI`, see [docs/aws-setup.md](docs/aws-setup.md#3-github). `CD` doesn't
      check that.
- [ ] You accept what a dev deployment can do to production in the same AWS account, see
      [docs/infrastructure.md](docs/infrastructure.md#dev-and-production-share-an-account).
- [ ] `infra/envs/prod.tfvars`: `deletion_protection = true`, and the capacity fits. With `count = 1`, a container
      that crashes means a short outage.
- [ ] Someone has tried to restore a backup once.
- [ ] A budget alert is set up in AWS. Nothing here limits the cost.
- [ ] The first admin has a long password that is used nowhere else.
