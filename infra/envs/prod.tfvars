environment = "prod"

# Capacity. cpu: 256 = 0.25 vCPU. memory in MB. count: how many copies run.
# Terraform rejects pairs that Fargate doesn't offer; variables.tf lists the valid ones.
api = { cpu = 256, memory = 512, count = 1 }
web = { cpu = 256, memory = 512, count = 1 }

use_spot = false

# Not allowed in production: tables come from migrations only.
auto_sync = false

# To destroy production, set this to false and apply first.
deletion_protection = true

# Add 1 and apply to replace the database password and the JWT secret. Everyone is signed out.
# If that apply fails, add 1 again before retrying: see secrets.tf.
secrets_version = 1

# A custom domain needs all three. Both certificates must be issued already, for this domain.
# domain_name                = "app.example.com"
# cloudfront_certificate_arn = "arn:aws:acm:us-east-1:<account>:certificate/<id>" # always us-east-1
# alb_certificate_arn        = "arn:aws:acm:<region>:<account>:certificate/<id>"  # the app's region
