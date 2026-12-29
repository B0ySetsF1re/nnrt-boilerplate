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

  # One state per environment. Which one is chosen here, with the key, and not by the -var-file of a
  # later plan or apply. The folder .terraform remembers the choice, so run this again, with
  # -reconfigure, whenever you switch to the other environment:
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

# Remembers in the state which environment it belongs to. If you forget the init above, a plan with the
# other environment's settings fails here, before anything changes. `terraform destroy` doesn't check
# this: it always destroys the environment of the state, whatever the settings say. So always run the
# init above right before a destroy, as the deployment workflow does.
resource "terraform_data" "state_environment" {
  input = var.environment

  lifecycle {
    ignore_changes = [input]

    postcondition {
      condition     = self.output == var.environment
      error_message = "This is the state of ${self.output}, but the settings are for ${var.environment}. Run terraform init -reconfigure with the right key: see versions.tf."
    }
  }
}

provider "aws" {
  region = var.region

  # Project and Environment are more than labels. They keep the deploy role of one environment away
  # from the other one's network, CloudFront and private DNS: see infra/bootstrap.
  default_tags {
    tags = {
      Project     = var.project
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}
