# From an empty AWS account to a running site

You do this once per project, and a person does it: every command here that changes AWS or GitHub is one to read
and then run yourself, not to give to an agent. What gets built is described in
[infrastructure.md](infrastructure.md).

- [What it costs](#what-it-costs)
- [1. Bootstrap](#1-bootstrap)
- [2. Move its state to S3](#2-move-its-state-to-s3)
- [3. GitHub](#3-github)
- [4. Deploy dev](#4-deploy-dev)
- [5. The first admin](#5-the-first-admin)
- [6. Production](#6-production)
- [Later](#later): a domain, new secrets, destroying, Terraform by hand

## What it costs

Steps 1 to 3 cost a few cents a month, for stored files. **Step 4 starts the real cost, and step 6 the same again:**

| Per environment and month                      |               |
| ---------------------------------------------- | ------------- |
| Two containers, 0.25 processor and 0.5 GB each | $14.42        |
| Load balancer                                  | $16.43        |
| Four public IPv4 addresses                     | $14.60        |
| Postgres `db.t4g.micro` with 20 GB             | $13.98        |
| Private DNS zone                               | $0.50         |
| One secret                                     | $0.40         |
| **Total**                                      | **about $60** |

These are list prices for us-east-1 from December 2026, without tax. Traffic, logs and image storage come on top,
for a small site a few dollars at most. Dev is about $10 cheaper, since its containers run on Spot. An environment
costs the same when nobody visits it, so [destroy dev](#destroying-an-environment) when you don't need it.

Nothing here limits what you spend. In AWS, set up a budget with an alert under **Billing, Budgets** first.

## What you need

- An AWS account, and administrator access to it. Not the root user. A new account may start with
  [lower limits for containers](https://docs.aws.amazon.com/general/latest/gr/ecs-service.html#service-quotas-fargate).
- A GitHub repository with this code. **If it is private, it needs GitHub Pro, Team or Enterprise:** on the free plan,
  private repositories have no environment variables and no branch limits for environments, and `CD` needs both.
- **`master` as the default branch of that repository, with this code on it.** GitHub offers a workflow to run by hand only
  if its file is on the default branch. To deploy dev you also need a second branch, for example `develop`, pushed too.
- Node 26 and Terraform 1.17 through [mise](https://mise.jdx.dev) (`mise install`), the
  [AWS CLI](https://aws.amazon.com/cli/), the [GitHub CLI](https://cli.github.com) and `jq`.
- A project name: lowercase letters, digits and single hyphens, at most 23 characters, starting with a letter. Every
  AWS name starts with it. Two projects in one account can't be called `shop` and `shop-dev`.

Sign in to AWS in your terminal and check that it is the right account:

```sh
aws sts get-caller-identity
```

## 1. Bootstrap

Creates what must exist before the first deployment: the bucket for Terraform's state, four image repositories, and
one role per environment that GitHub may use. There are no AWS keys to store anywhere.

GitHub names a repository in one of two ways when it signs in to AWS. Get its ids, after `gh auth login`:

```sh
gh api repos/<owner>/<name> --jq '.owner.id, .id'
```

- Created, renamed or transferred **after July 15, 2026**: `<owner>@<first id>/<name>@<second id>`
- Older: `<owner>/<name>`

Then, in `infra/bootstrap`, look at what Terraform wants to create before you answer `yes`:

```sh
cd infra/bootstrap
terraform init
terraform apply -var project=<project> -var region=<region> -var github_repository='<repository>'
```

If the account already trusts GitHub Actions, add `-var create_oidc_provider=false`. AWS allows that only once per
account.

`terraform output` shows the values you need below. If you rename the repository later, apply this again with the new
name, or deployments can't sign in.

## 2. Move its state to S3

So far, Terraform's record of what it made is a file on your computer. In `infra/bootstrap/versions.tf`, remove the
`#` in front of the `backend "s3"` block and run:

```sh
terraform init -migrate-state \
  -backend-config="bucket=<state_bucket>" -backend-config="region=<region>"
```

Check that the record has arrived. This reads it from S3 and must list the bucket, the repositories and the roles:

```sh
terraform state list
```

Only then delete the local `terraform.tfstate` and `terraform.tfstate.backup`. Commit the changed `versions.tf`.

## 3. GitHub

**Environments** (Settings, Environments): create `dev` and `prod`. In each, add the variable `AWS_DEPLOY_ROLE_ARN` with
its own value from `deploy_role_arns`. It must not be a variable of the repository.

**Limit `prod` to the branch `master`** (Deployment branches and tags, Selected branches). AWS only checks the name of
the environment, so without this any branch could deploy production.

**Variables of the repository** (Settings, Secrets and variables, Actions, Variables):

| Name              | Value                                                                                |
| ----------------- | ------------------------------------------------------------------------------------ |
| `AWS_REGION`      | The region from step 1                                                               |
| `PROJECT_NAME`    | The project name from step 1                                                         |
| `TF_STATE_BUCKET` | The output `state_bucket`                                                            |
| `SKIP_DEPLOY`     | Optional. `true`: `CD` on `master` only makes releases, and deploys nothing anywhere |
| `SKIP_RELEASE`    | Optional. `true`: `CD` on `master` deploys without a new version                     |
| `DRAFT_RELEASE`   | Optional. `true`: releases on GitHub start as drafts                                 |

**Secrets.** If the project has its own (the starter has none), add them to both environments: see
[secrets.md](secrets.md#add-a-secret).

**Protect `master` before you deploy production.** `CD` doesn't look at the result of `CI`: without this rule, code whose
tests fail can be merged, released and deployed. Under Settings, Rules, Rulesets, add a ruleset for `master` that requires a
pull request and the checks `Quality`, `API tests`, `Web tests and build`, `Smoke test`, `Terraform` and
`Semantic PR validate`. `CD` pushes the release commit to `master`, so it then needs a key:

1. `ssh-keygen -t ed25519 -N '' -f release-key` makes two files.
2. Add `release-key.pub` as a deploy key with write access (Settings, Deploy keys).
3. Add "Deploy keys" to the bypass list of the ruleset for `master`.
4. Save the content of `release-key` as the secret `RELEASE_DEPLOY_KEY` in the environment `prod`, and delete both
   files.

**Approvals.** With required reviewers on an environment, GitHub may ask several times in one run, because several jobs
use the environment. In private repositories, reviewers need GitHub Enterprise. Don't add apps as custom protection
rules: some jobs here set `deployment: false`, and
[GitHub lets those fail with such a rule](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments).

## 4. Deploy dev

**From here on it costs money**, see [above](#what-it-costs).

On GitHub: Actions, CD, Run workflow, and choose any branch but `master`. If `CD` isn't in the list, its file isn't on
the default branch yet. The first run creates the database and
CloudFront, which takes AWS a while. The new address can take some minutes more until it works everywhere, and the run
waits up to 10 minutes for that. The address is at the end of the log and on the page of the environment.

If this first run fails halfway, add 1 to `secrets_version` in `infra/envs/dev.tfvars` and commit that before you
try again. Otherwise the database and the API could have different passwords.

## 5. The first admin

Nobody is an admin at first. Sign up, on dev at `<address>/api/docs`, or with:

```sh
curl <address>/api/v1/auth/signup -H 'content-type: application/json' \
  -d '{"role":"USER","firstName":"Ann","lastName":"Lee","email":"<email>","password":"<password>"}'
```

Then run the command `user:promote` once in a container of its own, with your administrator access. It costs less than
a cent. In `infra`, after `terraform init` as in [Terraform by hand](#terraform-by-hand):

```sh
aws ecs run-task --region <region> --launch-type FARGATE \
  --cluster "$(terraform output -raw cluster_name)" \
  --task-definition "$(terraform output -raw api_task_definition)" \
  --network-configuration "awsvpcConfiguration={subnets=[$(terraform output -json task_subnets | jq -r 'join(",")')],securityGroups=[$(terraform output -raw api_security_group)],assignPublicIp=ENABLED}" \
  --overrides '{"containerOverrides":[{"name":"api","command":["node","dist/cli/promote-user.js","<email>"]}]}'
```

The answer of the command is in CloudWatch, in the log group `/<project>/<environment>/api`:

```sh
aws logs tail /<project>/<environment>/api --region <region> --since 10m
```

## 6. Production

**It costs as much as dev again.**

1. Give the project migrations: [new-project.md](new-project.md#switch-to-migrations). Until then `CD` stops at "Check
   migrations", before anything is released.
2. Go through [Before production](../SPEC.md#before-production) in `SPEC.md`.
3. Merge to `master` and run `CD` on it. If this first run fails halfway, add 1 to `secrets_version` in
   `infra/envs/prod.tfvars`.
4. Make the first admin as in step 5. `/api/docs` is off in production, so use `curl`.

## Later

### A domain of your own

The environment has to be deployed already.

1. In AWS Certificate Manager, request a certificate for the domain in `us-east-1`, for CloudFront, and one in your
   region, for the load balancer. If your region is `us-east-1`, one is enough. Wait until they are issued.
2. Point the domain at the output `cloudfront_domain` (see [Terraform by hand](#terraform-by-hand)), with a CNAME record,
   or an ALIAS record for a domain without a prefix. Do this before the next step: `CD` checks the new domain for up to 10
   minutes, and the run fails if it doesn't answer by then. The deployment itself stays.
3. Set `domain_name`, `cloudfront_certificate_arn` and `alb_certificate_arn` in the `.tfvars` file and run `CD`.

The site answers with errors for some minutes while this changes, and the old `cloudfront.net` address stops working. The
same happens when you remove the domain.

### New secrets

See [secrets.md](secrets.md): adding one of your own, changing it, and replacing the database password.

### Destroying an environment

**Dev:** Actions, Destroy. Choose `dev` and type it again. The database and the uploaded files are gone for good. The
images stay, for a few cents. `CD` builds dev again whenever you want.

**Production** is protected:

1. Set `deletion_protection = false` in `infra/envs/prod.tfvars`. The test `prod` in
   `infra/tests/environment.tftest.hcl` expects protection, so change it too.
2. Run `CD` on `master`.
3. Copy the uploaded files you want to keep, then empty the bucket `<project>-prod-uploads-<account id>`.
4. Run Destroy for `prod`. A last snapshot of the database stays, and costs a little until you delete it.

### Terraform by hand

Normally only the workflows run Terraform on `infra/`. To read outputs or repair something, choose the environment
first, every time:

```sh
cd infra
export TF_VAR_project=<project> TF_VAR_region=<region>
terraform init -reconfigure -backend-config="bucket=<state_bucket>" \
  -backend-config="key=<environment>/terraform.tfstate" -backend-config="region=<region>"
terraform output
```

`plan` and `apply` also ask for `app_secret_names`. **If the project has secrets of its own, use `CD` instead:** `[]` would
delete them from AWS.

`terraform destroy` takes the environment of the last `init`, whatever settings file you name. Use the workflow.
