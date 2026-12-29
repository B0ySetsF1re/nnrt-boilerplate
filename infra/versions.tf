terraform {
  required_version = "~> 1.17"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
  }

  # One state per environment. The bucket, key and region are left out on purpose, so that nobody
  # can apply one environment on top of the other's state by forgetting a flag:
  #
  #   terraform init -reconfigure \
  #     -backend-config="bucket=<state_bucket of infra/bootstrap>" \
  #     -backend-config="key=<environment>/terraform.tfstate" \
  #     -backend-config="region=<region>"
  backend "s3" {
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project     = var.project
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}
