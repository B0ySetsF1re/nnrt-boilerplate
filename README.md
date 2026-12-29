# nnrt-boilerplate

A starting point for full-stack projects: a NestJS API and a Next.js web app in one repository, with users, sign-in,
image uploads, tests, CI, and Terraform that puts it on AWS. NNRT stands for Nest.js, Next.js, React and TypeORM.

- **API:** NestJS 12, TypeORM, Postgres 18, in `apps/api`
- **Web app:** Next.js 16, React 19, Tailwind 4, in `apps/web`
- **Shared types:** `packages/contracts`
- **AWS:** ECS Fargate, RDS, S3, CloudFront, in `infra`

## Start

You need Docker with Compose, and Node 26. [mise](https://mise.jdx.dev) installs the right versions of Node and
Terraform:

```sh
mise trust && mise install
npm install
npm run dev
```

Without mise's shell setup, put `mise exec --` in front of the `npm` commands.

- http://localhost:3000: the web app. It should say `API ok`.
- http://localhost:3000/api/docs: the API's endpoints, to try out.
- Sign in as `example@e.mail` with the password `password`. This admin exists only on your machine.

The first start copies `.env.example` to `.env.development` in `apps/api` and `apps/web`. Git ignores the copies: change your
local settings there. If the API says after a pull that a setting is missing, copy its line from `.env.example`.

**Every start or reload of the API empties the local database.** Stop with Ctrl+C. Postgres keeps running until
`docker compose down -v`, which also deletes its data.

If port 5432 is taken, choose another one before all commands here and below:

```sh
export POSTGRES_PORT=55432 TYPEORM_PORT=55432
```

If the API says `database "nnrt_local" does not exist`, it has reached the Postgres of another project: check both.
After changing that name, run `docker compose down -v` once.

The API needs port 8080 and the web app 3000. To move the API, for example to 8090:

```sh
PORT=8090 API_URL=http://localhost:8090 CDN=http://localhost:8090/api/v1/files/download npm run dev
```

## Everyday commands

| Command                                             | What it does                                             |
| --------------------------------------------------- | -------------------------------------------------------- |
| `npm test`                                          | Unit tests. Needs Postgres                               |
| `npm run test:e2e`                                  | Tests the built API over HTTP. Needs Postgres and Docker |
| `npm run lint`, `npm run typecheck`                 | Checks                                                   |
| `npm run format`                                    | Formats everything                                       |
| `npm run build`                                     | Builds everything                                        |
| `scripts/smoke.sh`                                  | Builds both images and tests them together. Needs Docker |
| `docker compose --profile app up -d --build --wait` | Runs both apps from their images, on the same ports      |
| `docker compose --profile app down -v`              | Stops them and Postgres, and deletes their data          |

Start Postgres alone with `docker compose up -d --wait postgres`.

The page's link to the API docs works with `npm run dev` and when deployed. With `--profile app` nothing forwards `/api`
to the API, so open http://localhost:8080/api/docs instead.

## Read more

- [SPEC.md](SPEC.md): what it does: endpoints, data, settings, and a checklist before production
- [docs/new-project.md](docs/new-project.md): start your own project from this one
- [docs/aws-setup.md](docs/aws-setup.md): put it on AWS, and what that costs
- [docs/infrastructure.md](docs/infrastructure.md): how the AWS side works
- [docs/secrets.md](docs/secrets.md): where secrets are, and adding one
- [docs/trpc.md](docs/trpc.md): add tRPC
- [AGENTS.md](AGENTS.md): conventions and rules, for people too

## Working with Claude Code

Start `claude` in the root of the repository, not in a folder below it: the project's settings are only read there. They
allow everyday commands, block `terraform apply`, `terraform destroy` and `gh workflow run`, and format files after each
edit. The blocking catches mistakes, not intent: a script can get around it. What really protects your site is a terminal
that is signed in neither to AWS nor to GitHub. **A signed-in `gh` is enough to deploy or destroy**, through the workflows.

`terraform test` runs without asking. A test file without `mock_provider "aws"` would create real, paid resources if the
terminal is signed in to AWS.

The Superpowers plugin is turned on but has to be installed once per copy:

```sh
claude plugin install superpowers@claude-plugins-official --scope project
```

Claude Code also asks once whether to use Context7, the documentation server in `.mcp.json`. It works without an account.

## License

[MIT](LICENSE)
