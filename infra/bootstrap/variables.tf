variable "project" {
  description = <<-EOT
    Name of the project. Every AWS name starts with it. The same value goes to infra/.
    With several projects in one AWS account, no name may be another one plus -dev or -prod, with or
    without more after it: next to shop, a project shop-dev would be reachable for shop's dev role.
  EOT
  type        = string

  # The same rules as in infra/variables.tf, so that a name accepted here also works there.
  validation {
    condition     = can(regex("^[a-z][a-z0-9]*(-[a-z0-9]+)*$", var.project))
    error_message = "Use lowercase letters, digits and single hyphens, starting with a letter."
  }
  validation {
    condition     = length(var.project) <= 23
    error_message = "The project name can have at most 23 characters."
  }
  validation {
    condition     = !can(regex("^(aws|ssm|internal-|sg-|sthree-|amzn-)", var.project))
    error_message = "AWS reserves names that start with aws, ssm, internal-, sg-, sthree- or amzn-."
  }
}

variable "region" {
  description = "AWS region of the state, the images and both environments."
  type        = string
  default     = "us-east-1"
}

variable "github_repository" {
  description = <<-EOT
    The GitHub repository that may deploy, as GitHub names it when it signs in to AWS.
    Repositories created, renamed or transferred after July 15, 2026: owner@OWNER-ID/name@REPO-ID.
    Older ones: owner/name. Both ids: gh api repos/<owner>/<name> --jq '.owner.id, .id'
  EOT
  type        = string

  validation {
    condition     = can(regex("^[A-Za-z0-9-]+(@[0-9]+)?/[A-Za-z0-9._-]+(@[0-9]+)?$", var.github_repository))
    error_message = "Use owner/name or owner@OWNER-ID/name@REPO-ID, without wildcards."
  }
}

variable "create_oidc_provider" {
  description = "Set to false if this AWS account already trusts GitHub Actions. An account can do so only once."
  type        = bool
  default     = true
}
