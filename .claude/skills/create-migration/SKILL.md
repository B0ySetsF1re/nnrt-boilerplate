---
name: create-migration
description: Creates, checks and reverts a TypeORM migration for the API. Use after adding or changing an entity in a project that already has migrations, or when a deployment stops at "Check migrations".
---

# Create a migration

First see whether the project uses migrations:

```sh
ls apps/api/src/database/migrations
```

If the folder is missing, it doesn't yet: the tables follow the entities, and an entity change needs
nothing more. To change that, follow "Switch to migrations" in `docs/new-project.md`.

If Postgres runs on another port than 5432, set `TYPEORM_PORT` for all commands here.

## 1. Generate

Change the entity first. A migration is the difference between the entities and a database, so take a
database that has only the existing migrations. The one that `npm run dev` uses may not fit.

```sh
docker compose up -d --wait postgres
docker compose exec -T postgres dropdb -U postgres --if-exists migrations
docker compose exec -T postgres createdb -U postgres migrations
export TYPEORM_DATABASE=migrations TYPEORM_LOGGING=false
npm run migration:run -w @repo/api
npm run migration:generate -w @repo/api -- src/database/migrations/AddNoteColor
npx prettier --write apps/api/src/database/migrations
```

Use a name that says what changes. TypeORM puts the time in front. "No changes in database schema were found"
means that the entity isn't in `entities` in `apps/api/src/database/options.ts`, or that nothing changed.

## 2. Read it

Generated SQL is a draft. Look for:

- **A changed column.** For another type or length, TypeORM writes `DROP COLUMN` and `ADD`, and **everything in the
  column is gone**. Write it yourself, both ways:
  `ALTER TABLE "files" ALTER COLUMN "title" TYPE character varying(300)`.
- **A renamed column or table.** TypeORM sees that only if nothing else about it changed. Otherwise it is a drop too.
- **A new column that can't be null**, without a default. It fails as soon as the table has rows. Add a default,
  or fill the column in the migration first.
- **Anything the running version still needs.** During a deployment, old and new containers use the
  database at the same time, and a failed deployment goes back to the old one. So add first, and remove or
  rename in a later release.
- **More than about 3 minutes of work**, for example on a big table. On AWS, a new container that isn't ready
  after about 210 seconds is replaced, which undoes the migration, and the next one starts it again. So it never
  finishes, and ECS goes back to the old version. For up to about 5 minutes, raise `api_start_seconds` in
  `infra/ecs.tf`: 300 is the most that AWS allows. Split anything longer into smaller migrations, one per release.
- **`down`** has to undo `up`.

## 3. Check

```sh
npm run migration:run -w @repo/api
npm run migration:revert -w @repo/api
npm run migration:run -w @repo/api

docker compose exec -T postgres dropdb -U postgres --if-exists check
docker compose exec -T postgres createdb -U postgres check
TYPEORM_DATABASE=check npm run db:check -w @repo/api
```

`db:check` must end with "No changes in database schema were found". CD runs the same check before it
releases or deploys production. For a migration that moves data, also put some rows in before you run it.

Clean up, or the next `npm run dev` in this shell uses the wrong database:

```sh
docker compose exec -T postgres dropdb -U postgres migrations
docker compose exec -T postgres dropdb -U postgres check
unset TYPEORM_DATABASE TYPEORM_LOGGING
```

## 4. Commit

The entity, the migration and `SPEC.md` go into one commit. Never change a migration that has been
deployed: write another one. Deployed containers run new migrations by themselves when they start.
