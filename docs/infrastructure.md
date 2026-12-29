# How the AWS side works

What `infra/` builds and how it behaves. To set it up, follow [aws-setup.md](aws-setup.md), which also has
the costs. The comments in the `.tf` files give the reasons for single settings.

```
browser ─https→ CloudFront → load balancer ─ /api/* → API ─→ Postgres (private)
                                           │            └──→ S3 (uploads)
                                           └ the rest → web app ─ private name → API
```

There are two environments, `dev` and `prod`, from the same code. Each has its own network, containers,
database, bucket, secrets and image repositories. The differences are in `infra/envs/dev.tfvars` and
`infra/envs/prod.tfvars`:

|                       | dev                                   | prod                                       |
| --------------------- | ------------------------------------- | ------------------------------------------ |
| Deployed from         | any branch but `master`               | `master`                                   |
| Tables                | follow the entities                   | from migrations                            |
| Containers            | Spot: cheaper, AWS can interrupt them | on demand                                  |
| `/api/docs`           | on                                    | off                                        |
| Database backups      | none                                  | 7 days, and a last snapshot when destroyed |
| Protected from delete | no                                    | database and load balancer                 |

## The parts

- **CloudFront** gives the site an https address without a domain of your own. Only `/_next/static/*` is
  cached. It serves from North America and Europe, so it is slower elsewhere.
- **The load balancer** accepts only CloudFront: by address, and by a secret header that CloudFront adds. Between
  the two, traffic is plain HTTP until you [set a domain](aws-setup.md#a-domain-of-your-own).
- **Containers** run on ECS Fargate, ARM64. They have public addresses, because that is cheaper than a NAT
  gateway, but accept connections only from the load balancer, and the API also from the web app. They can
  only call out over HTTPS. Mail over another port needs a rule in `infra/security.tf`.
- **Postgres** is an RDS `db.t4g.micro` with 20 GB, in one zone, without a way to or from the internet. Minor
  versions install themselves.
- **Uploads** are in a private bucket and are served by the API. There are no older versions of a file: what is
  deleted is gone.
- **Secrets** are in Secrets Manager, under `<project>/<environment>/`. Terraform makes the database password and the
  key for the tokens, and copies the project's own ones from GitHub: see [secrets.md](secrets.md). They aren't in
  Terraform's state.
- **Logs** are in CloudWatch for 14 days, in `/<project>/<environment>/api` and `/<project>/<environment>/web`.
- **Terraform's state** is in the bucket that `infra/bootstrap` made, one file per environment.

How much runs, and changing it: `.claude/skills/change-capacity/SKILL.md`.

## A deployment

`CD` builds two images, tagged with the commit, and applies `infra/`. ECS starts new containers next to the old
ones, waits until they are healthy, and then stops the old ones. So for a while both versions run, on the same
database. If the new ones don't start, ECS goes back to the old version and the run fails.

A new API container runs the migrations, or makes the tables, before it answers. It has about 210 seconds: 180 from
`api_start_seconds` in `infra/ecs.tf`, and three failed health checks. Then ECS replaces it, and the next one starts from the
beginning, so a longer migration never finishes. Raise `api_start_seconds` before you deploy one. AWS allows at most 300, so
split what needs more than 5 minutes. `Waiting for another instance to finish preparing the database` in the log is
normal when several containers start.

On `master`, `CD` first checks that the migrations match the entities, then makes the release, and then
deploys. If a job fails after the release, choose **Re-run failed jobs**: that deploys the same version. A new run
would make another version.

To go back to an older version of the code, revert the commit and run `CD`. A migration that has run stays.

`CD` keeps the last 10 images of each app. Cancelling a run is possible but can leave a lock on the state; the
log then says how to remove it.

## Dev and production share an account

Each environment has its own deploy role. Dev's can't read production's secrets, files, state or images, or
delete its database. AWS can't limit everything, though. Whoever can run a job in the GitHub environment `dev`,
by default anyone who can push a branch, could still:

- start a container or a load balancer in production's network, and perhaps receive visitors' requests there
- give production's network another private DNS zone, which cuts the API off from the database or the web app
  from the API
- change the tags of the API's private name, and then the name itself
- deregister production's task definitions. What runs goes on, and the next deployment makes new ones
- read production's settings: names of secrets but not their values, addresses, and the secret header of the load
  balancer
- delete a Route 53 zone that is empty, and change the parts of production's network that AWS made itself: its
  default route table and default security group

Only separate AWS accounts close this. It gets less likely if you limit the GitHub environment `dev` to certain
branches. All of it is true the other way round too, and the roles can also change networks, CloudFront and
private DNS of other projects in the account.

**With two accounts,** apply `infra/bootstrap` in both, and set `TF_STATE_BUCKET` in each GitHub environment instead
of in the repository. Nobody has tried that yet.

## Restoring a backup

Production's database can be restored to any moment of the last 7 days. The deploy roles aren't allowed to:
with them, dev could copy production's data. It takes an administrator, and nobody has tried these steps yet, so
try them once before you need them:

1. In RDS, choose **Restore to point in time** for `<project>-prod`. That makes a second database, which costs as much
   as the first. Give it the subnet group, security group and parameter group of the first, and its tags
   `Project` and `Environment`. It must not be public.
2. Pause the API: `count = 0` in `infra/envs/prod.tfvars`, and run `CD`.
3. Rename the old database, and then the new one to `<project>-prod`.
4. Tell Terraform about the new one, in `infra` with production's state (see
   [aws-setup.md](aws-setup.md#terraform-by-hand)):
   `terraform state rm aws_db_instance.main`, then
   `terraform import -var-file=envs/prod.tfvars -var image_tag=none -var 'app_secret_names=[]' aws_db_instance.main <project>-prod`.
5. Set `count` back, add 1 to `secrets_version`, since the restored database has an old password, and run `CD`.
6. When all is well, delete the old database.

Uploaded files aren't part of the backup.
