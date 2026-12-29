# API

NestJS on Node's own HTTP server (`NodeAdapter`), TypeORM 1, Postgres. The guides for the two most
common jobs are `.claude/skills/add-api-module/SKILL.md` and `.claude/skills/create-migration/SKILL.md`.

- `src/modules/<name>`: controller, service, DTOs and entities of one feature
- `src/common`: what modules share, such as decorators, query DTOs, and the error and response shapes
- `src/database`: connection, startup steps, project migrations in `migrations` once there are any
- `src/multipart`: uploads and where they are stored, on disk or in S3
- `src/app.setup.ts`: everything global. `main.ts` and the tests share it

## Traps

- **New entities are listed by hand** in `entities` in `src/database/options.ts`. Without that there is no
  table.
- **An enum in a request DTO needs `@Reflect.metadata('design:type', String)`** above `@IsEnum`. SWC
  records the enum itself as the type, and an object sent as the value would then answer 500 instead
  of 400. Never put `@Type` on the same property: a list would answer 500.
- **`useDefineForClassFields` is off on purpose**, in `tsconfig.json` and `.swcrc`: some classes read
  constructor parameters in their field initialisers. Keep the two files the same.
- **Entities that import each other** need `Relation<>` around the property type.
- **The password hash never leaves the API.** `UserEntity.password` isn't selected by default; only sign-in
  asks for it. When a response contains a user, pick `id` and `role` or return a loaded entity through
  `ClassSerializerInterceptor`.
- **A `catch` that turns a database error into an answer** throws `databaseFailure(logger, error, answer)`
  from `src/common/errors`. It logs the cause and makes an outage a 503. Never log the error itself: a failed
  query carries its parameters, password hashes included.
- **Column names from a client** go through `applyQueryOptions`, never into a query string.
- **Settings**: read secrets and other text with `ConfigService.getString`, since `get` turns digits into
  a number, and on/off settings with `readFlag`. A new variable goes into `.env.example`,
  `.env.test`, `docker-compose.yaml`, `infra/ecs.tf`, the test
  `api_container` in `infra/tests/environment.tftest.hcl`, and the table in `SPEC.md`. A secret goes another way:
  follow `docs/secrets.md`.
- `strict` is off here, unlike in the rest of the repo.
- `src/metadata.ts` is generated for Swagger by the build. Don't edit or commit it.

## Tests

- Unit tests sit next to the code as `*.spec.ts` and use a real Postgres. Each Vitest worker has its own
  database and upload folder.
- Unit tests that pass print no log, one that fails prints its own. To see all of it, add `--silent=false`.
- `test/*.e2e-spec.ts` run against the built API. `test/parity` records what clients rely on.
- Tests build their tables from the entities, also after the project has switched to migrations.
