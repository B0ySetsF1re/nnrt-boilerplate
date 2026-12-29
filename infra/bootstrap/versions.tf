terraform {
  required_version = "~> 1.17"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }

  # The first apply creates the bucket for the states, so its own state starts as a local file.
  # Afterwards, remove the # below and move the state there. Nobody else can apply this until then.
  #
  #   terraform init -migrate-state \
  #     -backend-config="bucket=<state_bucket>" -backend-config="region=<region>"
  #
  # backend "s3" {
  #   key          = "bootstrap/terraform.tfstate"
  #   encrypt      = true
  #   use_lockfile = true
  # }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project   = var.project
      ManagedBy = "terraform"
    }
  }
}
