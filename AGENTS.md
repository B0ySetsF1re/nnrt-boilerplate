# nnrt-boilerplate

A full-stack starter that new projects are copied from: a NestJS API and a Next.js web app in one npm
workspace, deployed to AWS with Terraform.

`SPEC.md` says what it does today: endpoints, data, settings, oddities kept on purpose. Read it before
you change behaviour, and update it in the same commit.

## Layout

- `apps/api` (`@repo/api`): NestJS 12, TypeORM, Postgres
- `apps/web` (`@repo/web`): Next.js 16 App Router, Tailwind 4, runs as a Node server
- `packages/contracts` (`@repo/contracts`): enums, error codes and response types used by both
- `infra`: Terraform for one environment; `infra/bootstrap` is applied once per AWS account
- `scripts`: what the npm scripts and workflows call
- `docs`: guides, see [Where to look](#where-to-look)

`apps/api`, `apps/web` and `infra` have their own `AGENTS.md`. Read it before you work there.

## Commands

Run them in the repository root, with Node 26. If `node -v` shows another version, put
`mise exec --` in front.

- `npm run dev`: Postgres, API on 8080, web app on 3000. **Every start or reload of the API wipes the
  local database**
- `npm run lint`, `npm run format`, `npm run typecheck`, `npm run build`
- `npm test`: unit tests. Needs Postgres: `docker compose up -d --wait postgres`
- `npm run test:e2e`: builds the API and tests it over HTTP. Needs Postgres and Docker
- `scripts/smoke.sh`: builds both images and runs them together. Needs Docker
- One test file: `npm test -w @repo/api -- src/modules/users/users.service.spec.ts`. After a change in
  `packages/contracts`, run `npm run build:contracts` first
- API unit tests print logs only when they fail. To see all of them:
  `npm test -w @repo/api -- --silent=false`

If port 5432 is taken, set both `POSTGRES_PORT` and `TYPEORM_PORT` to a free one for all of these, for
example `export POSTGRES_PORT=55432 TYPEORM_PORT=55432`.

CI also runs `npm run format:check`, `npm audit --audit-level=high --omit=dev` and the Terraform checks.

## Conventions

- Everything is an ES module. In `apps/api` and `packages`, relative imports end in `.js`, also for
  `.ts` files. In `apps/web`, leave the ending out, or Turbopack doesn't find the file: `@/lib/api` from a
  page, `./api` inside `lib`, where the tests don't know the alias.
- Import types with `import type`.
- SWC compiles without checking types, so a green test run doesn't mean the types are right. Run
  `npm run typecheck`.
- What both apps need, such as an enum or a response type, goes into `packages/contracts`.
- Stay on TypeScript 6 and ESLint 9: `typescript-eslint` and `eslint-config-next` don't support the
  next major versions yet.
- A new workspace package needs a `COPY` line in both Dockerfiles.
- Comments say why, not what.

## How to work

1. **Design.** For anything bigger than a small fix, agree on what to build first. Write it down in
   `docs/superpowers/specs`, which git ignores.
2. **Plan.** Split it into steps that can each be tested, in `docs/superpowers/plans`.
3. **Tests first.** Write the failing test, see it fail, then write the code.
4. **Review.** Check the diff against `SPEC.md` and this file before you call it done, and run what CI
   runs. In Claude Code, the agents `code-reviewer` and `infra-reviewer` do this.

The Superpowers plugin has a skill for each step. `.claude/skills` has step-by-step guides for
an API module, a web page, a migration, tRPC and capacity. They are plain Markdown for any agent.

## Git and releases

- Commits and pull request titles follow Conventional Commits, for example `fix(api): ...`. The types are in
  `.commitlintrc.json`.
- Hooks format and lint on commit and run `npm test` on push, so pushing needs Postgres.
- `CD` is started by hand on GitHub: `main` releases and deploys production, any other branch deploys
  dev. It writes the changelog and the versions.

## Never

- Never run `terraform apply`, `terraform destroy` or `scripts/infra.sh`, in any form.
- Never start or repeat a workflow, with `gh workflow run`, `gh run rerun` or `gh api`. `CD` and `Destroy`
  deploy and destroy for real, and only a person starts them.
- Never edit `CHANGELOG.md` or a `version` in a `package.json`.
- Never turn on `TYPEORM_DROP_SCHEMA` outside local development and tests.
- Never edit `apps/api/src/database/sample-admin`, or a migration that has been deployed.
- Never return, log or copy a password hash. It stays inside the API.
- Never put a real secret into a file that git tracks, `.env.example` and `.env.test` included.
- Never change an assertion in `apps/api/test/parity` just to make it pass: it records what clients rely on.

## Where to look

- `docs/infrastructure.md`: how the AWS side is built and behaves
- `docs/aws-setup.md`: from an empty AWS account to a running site
- `docs/secrets.md`: where secrets are, and adding one
- `docs/new-project.md`: what to change after copying this repo, and the switch to migrations
- `docs/trpc.md`: adding tRPC, which isn't installed
