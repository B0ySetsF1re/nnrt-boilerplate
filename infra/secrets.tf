# The database password and the JWT secret.
#
# "ephemeral" values exist only while Terraform runs, and "_wo" (write-only) arguments send them to
# AWS without keeping them in the state or a plan file. Each run makes new values, but they are only
# sent when secrets_version changes.
#
# To replace both, add 1 to secrets_version and apply. The order is: new password in RDS, then in
# Parameter Store, then new API tasks, because the version is part of their task definition. Until
# the new tasks run, a few minutes, the old ones keep their open database connections but can't open
# new ones. Tokens signed with the old JWT secret stop working, so everyone has to sign in again.
#
# IF AN APPLY THAT SETS NEW SECRETS FAILS, THE FIRST ONE INCLUDED: add 1 again, then apply. RDS may
# have got the new password and Parameter Store not. A plain retry would make a different password
# and send it only to the one that is still missing it. A new number sends the same one to both.

# Letters and digits only: they need no escaping, and RDS forbids some symbols.
ephemeral "random_password" "database" {
  length  = 40
  special = false
}

ephemeral "random_password" "jwt" {
  length  = 64
  special = false
}

resource "aws_ssm_parameter" "database_password" {
  name             = "/${var.project}/${var.environment}/database-password"
  description      = "Set by Terraform, together with the password in RDS"
  type             = "SecureString"
  value_wo         = ephemeral.random_password.database.result
  value_wo_version = var.secrets_version

  # RDS first: if it refuses the change, running and new tasks still have the password that works.
  depends_on = [aws_db_instance.main]
}

resource "aws_ssm_parameter" "jwt_secret" {
  name             = "/${var.project}/${var.environment}/jwt-secret"
  description      = "Set by Terraform. Signs the API's access tokens"
  type             = "SecureString"
  value_wo         = ephemeral.random_password.jwt.result
  value_wo_version = var.secrets_version
}

# Proves to the load balancer that a request came through our CloudFront. Both sides need it in
# their settings, so unlike the secrets above it is kept in the state, which is encrypted and
# private. To replace it: terraform apply -replace=random_password.origin_verify. Visitors get 403
# for the few minutes CloudFront needs to pick it up.
resource "random_password" "origin_verify" {
  length = 48
  # The listener would read * and ? as wildcards.
  special = false
}
