# Starting a project from this one

- [Copy it](#copy-it)
- [Change the names](#change-the-names)
- [Switch to migrations](#switch-to-migrations), once the tables have settled
- [AWS and GitHub](aws-setup.md), when you want to deploy

## Copy it

Start with a clean history, since the old one belongs to the starter. Terraform makes new secrets for each
environment.

```sh
git clone --depth 1 <address of this repository> my-project
cd my-project
rm -rf .git
git init -b main
```

The branches must be called `main` and, if you use one, `develop`: the workflows and the deployment look for these
names.

Then change the names below, and:

```sh
mise trust && mise install
npm install
git add -A
git commit -m "chore: start from the starter"
```

`npm install` after `git init`, because it also sets up the Git hooks. It writes the new name into
`package-lock.json`.

## Change the names

| Where                                                                               | What                                                                                |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `package.json`                                                                      | `name`, `author`, `homepage`, `repository`, `version`                               |
| `apps/api/package.json`, `apps/web/package.json`, `packages/contracts/package.json` | `version`, the same as in `package.json`                                            |
| `apps/api/src/app.setup.ts`, `apps/api/src/app.setup.spec.ts`                       | `nnrt-boilerplate API`, the title of the API docs and its test                      |
| `apps/web/app/layout.tsx`, `apps/web/app/page.tsx`                                  | `nnrt-boilerplate`, the title and heading of the page                               |
| Every `nnrt_local`: `git grep nnrt_local`                                           | The local database, so that two projects can't empty each other's                   |
| `.github/CODEOWNERS`                                                                | Who must review infrastructure and workflows                                        |
| `.github/ISSUE_TEMPLATE/bug_report.md`, `.github/ISSUE_TEMPLATE/feature_request.md` | They still ask about Nest                                                           |
| `LICENSE`                                                                           | The license of your project. Keep the notice of this one for the code you took over |
| `CHANGELOG.md`                                                                      | Empty it. `CD` fills it                                                             |
| `README.md`, `AGENTS.md`                                                            | The title and the first sentences                                                   |

With `version` set to `0.0.0`, the first release is made from there.

The name on AWS is separate: `project` in the bootstrap step and the GitHub variable `PROJECT_NAME`, both in
[aws-setup.md](aws-setup.md).

These can stay: the package names `@repo/api`, `@repo/web` and `@repo/contracts`, which nobody outside sees, and
`nnrtbp` in the names of test databases, folders and containers.

Search for what is left:

```sh
git grep -n -i "nnrt-boilerplate" -- ':!package-lock.json'
```

Then run `npm test`, with Postgres running (see [README.md](../README.md)).

## Switch to migrations

At first the tables follow the entities: change an entity, and the API changes the table when it starts. That is quick,
but it can delete columns with their data, so production refuses it. Before the first production deployment, or as soon as
the tables have settled, switch:

**1. Write the first migration.** Follow [create-migration](../.claude/skills/create-migration/SKILL.md) from step 1, with
`Init` as the name. The first `migration:run` there has nothing to do yet. `Init` creates all tables, without the sample
admin, which only exists locally.

**2. Turn the old way off**, in the same commit:

| File                                 | Change                                                                                              |
| ------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `apps/api/.env.example`              | `TYPEORM_SYNCHRONIZE=false`, `TYPEORM_MIGRATIONS_RUN=true`                                          |
| `apps/api/.env.development`          | the same. Git ignores this file, so everybody changes their own                                     |
| `docker-compose.yaml`                | the same two for `api`                                                                              |
| `infra/envs/dev.tfvars`              | `auto_sync = false`                                                                                 |
| `infra/tests/environment.tftest.hcl` | in `run "dev"`: `TYPEORM_SYNCHRONIZE = "false"`, `TYPEORM_MIGRATIONS_RUN = "true"`, and the message |
| `SPEC.md`                            | the table under "Database on start"                                                                 |

Leave `apps/api/.env.test` alone. The unit tests run from the source files and can't load migrations, so they go on
building their tables from the entities. `db:check` proves that the migrations make the same tables.

**3. Check it:**

```sh
npm run dev
npm test
npm run test:e2e
scripts/smoke.sh
terraform -chdir=infra init -backend=false -lockfile=readonly
terraform -chdir=infra test
```

`npm run dev` still empties the local database at every start, and now builds it from the migrations.

**4. Recreate the deployed dev once**, if there is one. Its tables exist already, so the first migration would fail
there. Run the workflow Destroy for `dev`, which deletes its data, and then `CD`.

From now on, every change of an entity needs a migration: use
[create-migration](../.claude/skills/create-migration/SKILL.md).

So that a pull request shows a missing migration, and not only `CD`, you can add this step at the end of the job `api` in
`.github/workflows/ci.yaml`. The tests make databases of their own, so the one it uses is still empty:

```yaml
- name: Compare the migrations with the entities
  run: npm run db:check -w @repo/api
```
