# --- Which environment ---

variable "project" {
  description = <<-EOT
    Name of the project. Every AWS name starts with it. The same value as in infra/bootstrap.
    With several projects in one AWS account, no name may be another one plus -dev or -prod, with or
    without more after it: next to shop, a project shop-dev would be reachable for shop's dev role.
  EOT
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9]*(-[a-z0-9]+)*$", var.project))
    error_message = "Use lowercase letters, digits and single hyphens, starting with a letter."
  }
  # Load balancer and target group names end at 32 characters, and the longest one here is
  # <project>-prod-api.
  validation {
    condition     = length(var.project) <= 23
    error_message = "The project name can have at most 23 characters."
  }
  # AWS keeps aws and ssm for itself, load balancers refuse internal-, security groups sg-, S3 the rest.
  validation {
    condition     = !can(regex("^(aws|ssm|internal-|sg-|sthree-|amzn-)", var.project))
    error_message = "AWS reserves names that start with aws, ssm, internal-, sg-, sthree- or amzn-."
  }
}

variable "environment" {
  description = "dev or prod. Also what the API gets as DEPLOY_ENV."
  type        = string

  validation {
    condition     = contains(["dev", "prod"], var.environment)
    error_message = "The environment must be dev or prod."
  }
}

variable "region" {
  description = "AWS region. The same one as in infra/bootstrap, where the images are."
  type        = string
  default     = "us-east-1"
}

variable "image_tag" {
  description = "Tag of the images to run. Both image repositories of the environment must have it before an apply."
  type        = string
}

# --- Capacity ---

variable "api" {
  description = "Size and number of API tasks. cpu: 1024 = 1 vCPU. memory in MB."
  type        = object({ cpu = number, memory = number, count = number })

  validation {
    condition     = contains(lookup(local.fargate_memory, tostring(var.api.cpu), []), var.api.memory)
    error_message = "Fargate doesn't offer this pair of cpu and memory. infra/variables.tf lists the valid ones."
  }
  validation {
    condition     = var.api.count >= 0 && floor(var.api.count) == var.api.count
    error_message = "count must be a whole number, 0 or more."
  }
}

variable "web" {
  description = "Size and number of web tasks. cpu: 1024 = 1 vCPU. memory in MB."
  type        = object({ cpu = number, memory = number, count = number })

  validation {
    condition     = contains(lookup(local.fargate_memory, tostring(var.web.cpu), []), var.web.memory)
    error_message = "Fargate doesn't offer this pair of cpu and memory. infra/variables.tf lists the valid ones."
  }
  validation {
    condition     = var.web.count >= 0 && floor(var.web.count) == var.web.count
    error_message = "count must be a whole number, 0 or more."
  }
}

variable "use_spot" {
  description = "Run on spare capacity: about 70% cheaper, but AWS can stop a task with two minutes' notice."
  type        = bool
}

# --- Data ---

variable "auto_sync" {
  description = "Let the API change its tables to match the entities on start. Off means project migrations run instead."
  type        = bool

  # The API refuses to start with this too. Here it fails before anything is deployed.
  validation {
    condition     = !(var.auto_sync && var.environment == "prod")
    error_message = "auto_sync can delete columns, so production must use migrations."
  }
}

variable "deletion_protection" {
  description = "Make AWS refuse to delete the database and the load balancer."
  type        = bool
}

variable "secrets_version" {
  description = "Add 1 to replace the database password and the JWT secret. See secrets.tf."
  type        = number

  validation {
    condition     = var.secrets_version >= 1 && floor(var.secrets_version) == var.secrets_version
    error_message = "secrets_version must be a whole number, 1 or more."
  }
}

# --- The project's own secrets. CD sets all three, see docs/secrets.md ---

variable "app_secrets" {
  description = "Names and values as JSON. Never kept in the state or a plan file."
  # Not a map: Terraform would read ${ and %{ in a value from the environment as code.
  type      = string
  default   = "{}"
  ephemeral = true
  sensitive = true

  # Or an apply that forgets the values would replace the stored ones with nothing.
  validation {
    # As text, since the names of an empty JSON object are no set of strings.
    condition     = jsonencode(sort(keys(jsondecode(var.app_secrets)))) == jsonencode(sort(var.app_secret_names))
    error_message = "app_secrets must have a value for each of app_secret_names, and for nothing else."
  }
}

variable "app_secret_names" {
  description = "The names in app_secrets, which may be known. [] deletes the stored ones."
  type        = set(string)
  # No default, or running Terraform by hand would delete them unasked.

  validation {
    condition     = length(setintersection(var.app_secret_names, ["TYPEORM_PASSWORD", "PASSPORT_SECRET"])) == 0
    error_message = "Terraform makes TYPEORM_PASSWORD and PASSPORT_SECRET itself."
  }
}

variable "app_secrets_version" {
  description = "Another number whenever a value in app_secrets changed. Then they are sent to AWS."
  type        = number
  default     = 0
}

# --- Custom domain: all three or none ---

variable "domain_name" {
  description = "Domain of the site. Without it, the site has a cloudfront.net address."
  type        = string
  default     = null

  validation {
    condition = (
      (var.domain_name == null) == (var.cloudfront_certificate_arn == null) &&
      (var.domain_name == null) == (var.alb_certificate_arn == null)
    )
    error_message = "Set domain_name, cloudfront_certificate_arn and alb_certificate_arn together, or none of them."
  }
}

variable "cloudfront_certificate_arn" {
  description = "Certificate for domain_name in us-east-1, the only region CloudFront takes them from."
  type        = string
  default     = null

  validation {
    condition     = var.cloudfront_certificate_arn == null || can(regex("^arn:[^:]+:acm:us-east-1:", var.cloudfront_certificate_arn))
    error_message = "CloudFront needs a certificate from ACM in us-east-1, whatever the app's region is."
  }
}

variable "alb_certificate_arn" {
  description = "Certificate for domain_name in the app's region, for the load balancer."
  type        = string
  default     = null
}

locals {
  name   = "${var.project}-${var.environment}"
  is_dev = var.environment == "dev"

  custom_domain = var.domain_name != null
  site_host     = local.custom_domain ? var.domain_name : aws_cloudfront_distribution.main.domain_name
  url           = "https://${local.site_host}"

  # Memory sizes in MB that Fargate offers for each cpu value, from
  # https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-tasks-services.html
  fargate_memory = {
    256   = [512, 1024, 2048]
    512   = [for gb in range(1, 5) : gb * 1024]
    1024  = [for gb in range(2, 9) : gb * 1024]
    2048  = [for gb in range(4, 17) : gb * 1024]
    4096  = [for gb in range(8, 31) : gb * 1024]
    8192  = [for gb in range(16, 61, 4) : gb * 1024]
    16384 = [for gb in range(32, 121, 8) : gb * 1024]
    32768 = [for gb in [60, 120, 244] : gb * 1024]
  }
}

data "aws_caller_identity" "current" {}

data "aws_partition" "current" {}
