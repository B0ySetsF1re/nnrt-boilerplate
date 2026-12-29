# Reads the real envs/*.tfvars, so the tests check what gets deployed and not a copy of it.

terraform {
  required_providers {
    terraform = {
      source = "terraform.io/builtin/terraform"
    }
  }
}

output "dev" {
  value = provider::terraform::decode_tfvars(file("${path.module}/../../envs/dev.tfvars"))
}

output "prod" {
  value = provider::terraform::decode_tfvars(file("${path.module}/../../envs/prod.tfvars"))
}
