# Infrastructure

`*.tf` here is one environment, dev or prod; `bootstrap` is what has to exist before. Read
`docs/infrastructure.md` first.

**Never run `apply`, `destroy`, `import`, `state` or `plan`**, and don't sign in to AWS. What you can run
needs no account:

```sh
terraform fmt -recursive infra
terraform -chdir=infra init -backend=false -lockfile=readonly
terraform -chdir=infra validate
terraform -chdir=infra test
```

The same three with `-chdir=infra/bootstrap`. `validate` prints one deprecation warning in `infra`, which
`network.tf` explains.

- **Every test file needs `mock_provider "aws"`.** `terraform test` creates real resources without it.
- **Names** start with `<project>-<environment>`. The deploy role may only touch those names.
- **A new AWS service or permission** has to be allowed in `bootstrap/main.tf` first: in the deploy role,
  and in the task boundary if the containers use it. An administrator applies that by hand before the
  next deployment. Say so in the pull request.
- **Keep the tags** `Project` and `Environment`. They keep one environment's deploy role away from the other.
- **Secrets** are write-only and never reach the state; see `secrets.tf` before you touch them.
- **A new setting of the API** goes into `api_environment` in `ecs.tf` and into the test `api_container`, which
  expects the exact list.
- **Timeouts belong together:** `idle_timeout` in `alb.tf` must stay below `keepAliveTimeout` in
  `apps/api/src/app.setup.ts`.
- Say in the pull request what a change costs per month, and whether it replaces the database, the
  load balancer or CloudFront.
