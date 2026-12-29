---
name: change-capacity
description: Changes how much CPU, memory and how many containers dev or production run on AWS, pauses an environment, or turns Spot on or off. Use when the app is slow, runs out of memory, needs to handle more visitors, or should cost less.
---

# Change capacity

You edit a settings file. A person deploys it. Never run Terraform against AWS yourself.

## 1. Edit

`infra/envs/dev.tfvars` or `infra/envs/prod.tfvars`:

```hcl
api = { cpu = 256, memory = 512, count = 1 }
web = { cpu = 256, memory = 512, count = 1 }
```

- `cpu`: 256 is a quarter of a processor, 1024 a whole one.
- `memory`: in MB. Not every pair exists; `fargate_memory` in `infra/variables.tf` lists the valid ones.
- `count`: how many containers run. There is no automatic scaling. `0` pauses that app. The load balancer and the
  database keep running and costing.
- `use_spot`: about 70% cheaper, but AWS can stop a container with two minutes' notice.

Which one to change: out of memory, more `memory`; slow with one visitor, more `cpu`; slow with many, or no
interruption allowed when one container fails, `count` of 2 or more.

With more than one API container, each counts the rate limit on its own, so a visitor gets up to `count` times
as many requests. Each also opens up to 10 connections to the small database, twice that during a
deployment.

The database size is in `infra/database.tf` and the same for both environments. A change restarts it.

## 2. Say what it costs

Per container and month, us-east-1, 730 hours, without Spot:

`cpu / 1024 × $23.64 + memory / 1024 × $2.60 + $3.65` for its public address

| cpu, memory | Per container |
| ----------- | ------------- |
| 256, 512    | $10.86        |
| 512, 1024   | $18.07        |
| 1024, 2048  | $32.49        |

Prices from December 2026; check https://aws.amazon.com/fargate/pricing/ before a big change. What the rest
costs is in `docs/aws-setup.md`.

## 3. Check

```sh
terraform fmt -recursive infra
terraform -chdir=infra init -backend=false -lockfile=readonly
terraform -chdir=infra test
```

The tests read the real settings files. An impossible pair fails there. Changing `use_spot` also means changing what
the tests `dev` and `prod` in `infra/tests/environment.tftest.hcl` expect.

## 4. Hand over

Commit, and tell the person: what changes per month, and that it takes effect with the next `CD` run (any branch
for dev, `master` for production). New containers start before old ones stop, so visitors notice nothing.
Pausing is the exception: the site answers 503 until `count` is 1 again and `CD` has run.
