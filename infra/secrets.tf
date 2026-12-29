# Two secrets in AWS Secrets Manager, which the API gets as environment variables when it starts:
#
# - generated: the database password and the key for the tokens. Made here; nobody has to know them.
# - app: what the project brings itself, such as the key of a payment service. It comes from GitHub,
#   see docs/secrets.md, and exists only when there is something to put in.
#
# "ephemeral" values exist only while Terraform runs, and "_wo" (write-only) arguments send them to
# AWS without keeping them in the state or a plan file. So Terraform can't compare them. It sends them
# when the number next to them changes.

# --- Generated ---
#
# Each run makes new values, but they are only sent when secrets_version changes.
#
# To replace both, add 1 to secrets_version and apply. The order is: new password in RDS, then in
# Secrets Manager, then new API tasks, because the version is part of their task definition. Until
# the new tasks run, a few minutes, the old ones keep their open database connections but can't open
# new ones. Tokens signed with the old key stop working, so everyone has to sign in again.
#
# RDS and Secrets Manager have the same password only if both got it in the same apply. ADD 1 TO
# secrets_version AND APPLY, which sends a new one to both, whenever only one of them was set:
#
# - An apply that sets new secrets failed, the first one included. RDS may have got the password and
#   Secrets Manager not. A plain retry would make a different one, only for Secrets Manager.
# - Only the secret or only the database was created again. For example, destroying production while
#   it is protected: AWS refuses to delete the database, but the secret may be gone by then. The next
#   apply makes a new secret, with a password the database doesn't know.
#
# The sign is an API that can't start, with "password authentication failed" in its log.

# Letters and digits only: they need no escaping, and RDS forbids some symbols.
ephemeral "random_password" "database" {
  length  = 40
  special = false
}

ephemeral "random_password" "jwt" {
  length  = 64
  special = false
}

resource "aws_secretsmanager_secret" "generated" {
  name        = "${var.project}/${var.environment}/generated"
  description = "Made by Terraform: the database password, also set in RDS, and the key that signs access tokens"

  # Gone at once when deleted. AWS would keep the name taken for 7 days or more, and the environment
  # couldn't be created again in that time.
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "generated" {
  secret_id = aws_secretsmanager_secret.generated.id
  secret_string_wo = jsonencode({
    TYPEORM_PASSWORD = ephemeral.random_password.database.result
    PASSPORT_SECRET  = ephemeral.random_password.jwt.result
  })
  secret_string_wo_version = var.secrets_version

  # RDS first: if it refuses the change, running and new tasks still have the password that works.
  depends_on = [aws_db_instance.main]
}

# --- The project's own ---

resource "aws_secretsmanager_secret" "app" {
  count = length(var.app_secret_names) > 0 ? 1 : 0

  name        = "${var.project}/${var.environment}/app"
  description = "Copied from GitHub at each deployment that finds a change. Change the values there, not here"

  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "app" {
  count = length(aws_secretsmanager_secret.app)

  secret_id                = aws_secretsmanager_secret.app[0].id
  secret_string_wo         = jsonencode(var.app_secrets)
  secret_string_wo_version = var.app_secrets_version
}

locals {
  # ECS takes one value out of a secret with <arn>:<key>::
  api_secrets = merge(
    { for name in ["TYPEORM_PASSWORD", "PASSPORT_SECRET"] :
      name => "${aws_secretsmanager_secret_version.generated.secret_arn}:${name}::"
    },
    { for name in var.app_secret_names :
      name => "${aws_secretsmanager_secret_version.app[0].secret_arn}:${name}::"
    },
  )
}

# --- Not for the API ---

# Proves to the load balancer that a request came through our CloudFront. Both sides need it in
# their settings, so unlike the secrets above it is kept in the state, which is encrypted and
# private. To replace it: terraform apply -replace=random_password.origin_verify. Visitors get 403
# for the few minutes CloudFront needs to pick it up.
resource "random_password" "origin_verify" {
  length = 48
  # The listener would read * and ? as wildcards.
  special = false
}
