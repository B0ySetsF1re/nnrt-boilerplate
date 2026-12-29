# Secrets

| Which                                                                          | Comes from             | On AWS                                               | On your computer                     |
| ------------------------------------------------------------------------------ | ---------------------- | ---------------------------------------------------- | ------------------------------------ |
| Database password (`TYPEORM_PASSWORD`), key for the tokens (`PASSPORT_SECRET`) | Terraform makes them   | Secrets Manager, `<project>/<environment>/generated` | made-up values in `.env.development` |
| The project's own, such as the key of a payment service                        | you put them in GitHub | Secrets Manager, `<project>/<environment>/app`       | `.env.development`                   |

The API always reads environment variables. On AWS, ECS fills them from Secrets Manager when a container starts. Locally
they come from `apps/api/.env.development`, which git ignores. Neither the image nor Terraform's state contains a secret of
these two kinds.

## What happens at a deployment

1. `CD` takes the project's own secrets from the GitHub environment, `dev` or `prod`.
2. It checks them against the class in `apps/api/src/config/app-secrets.ts`. If one is missing or wrong, the run stops
   before Terraform starts, and names it without showing the value.
3. Terraform compares a version number, which is made from the values. Only if it is another one than last time, it writes the
   new values to Secrets Manager and starts new API containers.
4. The API checks the same class when it starts.

Change a value in GitHub, never in Secrets Manager: a change made there isn't noticed, and the next change from GitHub
overwrites it.

## Add a secret

The starter has none. For a key called `STRIPE_KEY`:

1. In `apps/api/src/config/app-secrets.ts`, add it to the class, with any rule of `class-validator`:

   ```ts
   import { Matches, getMetadataStorage, validateSync } from 'class-validator';

   export class AppSecrets {
     @Matches(/^sk_/)
     public readonly STRIPE_KEY: string;
   }
   ```

   Only long random values belong here, as services hand them out. Not a password that someone made up: the version
   number that Terraform keeps can be used to check guesses.

   Every property needs a rule, or it is ignored. With `@IsOptional()` as well, the API also starts without it.

2. In `.github/workflows/cd.yaml`, step "Deploy", add it under `env`:

   ```yaml
   STRIPE_KEY: ${{ secrets.STRIPE_KEY }}
   ```

3. Add a made-up value, one that follows the rule, to `apps/api/.env.example`, `apps/api/.env.test` and the `api` container
   in `docker-compose.yaml`. These files are public. Your own test key goes into `apps/api/.env.development`.
4. In GitHub, under Settings, Environments, add the real value as an environment secret, to `dev` and to `prod`. Use a test
   key for `dev`: anyone who can push a branch can get at the secrets of that environment.
5. Run `npm test`. It fails if you forgot step 2 or 3.

Everyone else has to copy the new line from `.env.example` into their own `.env.development` after pulling. Until then,
their API stops with `STRIPE_KEY is not set`.

Read it in the code with `configService.getString('STRIPE_KEY')`. The first secret makes `<project>/<environment>/app`, which
costs $0.40 a month per environment.

To remove a secret, undo the same places. With the last one, the secret in AWS is deleted too. It is gone a few minutes
before the new containers run. An old container that has to restart in that time can't, and neither can an older version
that you go back to.

## Replace the generated secrets

Add 1 to `secrets_version` in `infra/envs/<environment>.tfvars` and run `CD`. Terraform makes a new password and a new key,
gives the password to the database, saves both, and starts new API containers. Everyone has to sign in again. If the run fails,
add 1 again before the next one: `infra/secrets.tf` says why.

Nobody needs to see them. If you do, an administrator can read them in the AWS console under Secrets Manager.
