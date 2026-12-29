environment = "dev"

# Capacity. cpu: 256 = 0.25 vCPU. memory in MB. count: how many copies run, 0 pauses the app.
# Terraform rejects pairs that Fargate doesn't offer; variables.tf lists the valid ones.
api = { cpu = 256, memory = 512, count = 1 }
web = { cpu = 256, memory = 512, count = 1 }

# Spare AWS capacity: about 70% cheaper, but AWS can stop a task with two minutes' notice.
use_spot = true

# The API creates and changes its tables to match the entities. Turn it off once the project has
# its first migration. Only dev may use it.
auto_sync = true

deletion_protection = false

# Add 1 and apply to replace the database password and the JWT secret. Everyone is signed out.
# If that apply fails, add 1 again before retrying: see secrets.tf.
secrets_version = 1
