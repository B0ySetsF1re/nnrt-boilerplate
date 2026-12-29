# One environment's settings must not be applied to the other one's state. Only the check itself is
# applied here, and it exists in the state alone: nothing is created, not even a made-up answer.

mock_provider "aws" {}

mock_provider "random" {}

variables {
  project             = "shop"
  image_tag           = "abc123"
  environment         = "prod"
  api                 = { cpu = 256, memory = 512, count = 1 }
  web                 = { cpu = 256, memory = 512, count = 1 }
  use_spot            = false
  auto_sync           = false
  deletion_protection = true
  secrets_version     = 1
  app_secret_names    = []
}

run "first_apply_of_prod" {
  command = apply

  plan_options {
    target = [terraform_data.state_environment]
  }
}

run "next_apply_of_prod" {
  command = plan

  plan_options {
    target = [terraform_data.state_environment]
  }

  assert {
    condition     = terraform_data.state_environment.output == "prod"
    error_message = "The state should remember its environment."
  }
}

run "rejects_dev_settings_on_the_state_of_prod" {
  command = plan

  plan_options {
    target = [terraform_data.state_environment]
  }

  variables {
    environment = "dev"
  }

  expect_failures = [terraform_data.state_environment]
}
