# Run in infra/bootstrap/: terraform init -backend=false && terraform test

mock_provider "aws" {
  override_during = plan

  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
  mock_data "aws_partition" {
    defaults = { partition = "aws" }
  }
  mock_data "aws_iam_openid_connect_provider" {
    defaults = { arn = "arn:aws:iam::123456789012:oidc-provider/existing" }
  }
  mock_resource "aws_iam_openid_connect_provider" {
    defaults = { arn = "arn:aws:iam::123456789012:oidc-provider/created" }
  }
  mock_resource "aws_iam_policy" {
    defaults = { arn = "arn:aws:iam::123456789012:policy/shop-task-boundary" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/shop-deploy", id = "shop-deploy" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::states", id = "states" }
  }
  mock_resource "aws_ecr_repository" {
    defaults = { arn = "arn:aws:ecr:us-east-1:123456789012:repository/any" }
  }
}

variables {
  project           = "shop"
  github_repository = "octo-org/shop"
}

run "github_trust" {
  command = plan

  assert {
    condition = jsondecode(aws_iam_role.deploy.assume_role_policy).Statement == [{
      Effect    = "Allow"
      Action    = "sts:AssumeRoleWithWebIdentity"
      Principal = { Federated = "arn:aws:iam::123456789012:oidc-provider/created" }
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
          "token.actions.githubusercontent.com:sub" = [
            "repo:octo-org/shop:environment:dev",
            "repo:octo-org/shop:environment:prod",
          ]
        }
      }
    }]
    error_message = "Only this repository's dev and prod environments may use the deploy role."
  }
}

run "github_trust_with_ids" {
  command = plan

  variables {
    github_repository    = "octo-org@123456/shop@456789"
    create_oidc_provider = false
  }

  assert {
    condition     = strcontains(aws_iam_role.deploy.assume_role_policy, "\"repo:octo-org@123456/shop@456789:environment:prod\"")
    error_message = "Repositories made since July 2026 have ids in their name for AWS."
  }
  assert {
    condition = (
      length(aws_iam_openid_connect_provider.github) == 0 &&
      jsondecode(aws_iam_role.deploy.assume_role_policy).Statement[0].Principal.Federated == "arn:aws:iam::123456789012:oidc-provider/existing"
    )
    error_message = "An account can have GitHub's provider only once, so an existing one is reused."
  }
}

run "deploy_role_cannot_make_itself_an_administrator" {
  command = plan

  # Every statement that touches IAM applies to the environments' roles only, which leaves out the
  # deploy role itself.
  assert {
    condition = alltrue([
      for statement in jsondecode(aws_iam_role_policy.deploy_iam.policy).Statement :
      toset(flatten([statement.Resource])) == toset([
        "arn:aws:iam::123456789012:role/shop-dev-*",
        "arn:aws:iam::123456789012:role/shop-prod-*",
      ]) || statement.Action == "iam:CreateServiceLinkedRole"
    ])
    error_message = "The deploy role may only manage the environments' roles."
  }
  assert {
    condition = alltrue([
      for statement in jsondecode(aws_iam_role_policy.deploy_iam.policy).Statement :
      try(statement.Condition.StringEquals["iam:PermissionsBoundary"], "") == "arn:aws:iam::123456789012:policy/shop-task-boundary"
      if length(setintersection(flatten([statement.Action]), [
        "iam:CreateRole", "iam:PutRolePolicy", "iam:UpdateAssumeRolePolicy",
      ])) > 0
    ])
    error_message = "Creating a role or giving it permissions must require the boundary."
  }
  assert {
    condition = length(setintersection(
      flatten([for s in jsondecode(aws_iam_role_policy.deploy_iam.policy).Statement : s.Action]),
      ["iam:CreateRole", "iam:PutRolePolicy"],
    )) == 2
    error_message = "It still has to be able to create the environments' roles."
  }
  # Removing or editing the boundary, or managing users and policies, would be ways around it.
  assert {
    condition = length(setsubtract(
      [
        for action in flatten([
          for policy in [aws_iam_role_policy.deploy.policy, aws_iam_role_policy.deploy_iam.policy] :
          [for statement in jsondecode(policy).Statement : statement.Action]
        ]) : action if startswith(action, "iam:") || startswith(action, "sts:") || action == "*"
      ],
      [
        "iam:CreateRole", "iam:PutRolePolicy", "iam:DeleteRolePolicy", "iam:UpdateAssumeRolePolicy",
        "iam:DeleteRole", "iam:GetRole", "iam:GetRolePolicy", "iam:ListAttachedRolePolicies",
        "iam:ListInstanceProfilesForRole", "iam:ListRolePolicies", "iam:TagRole", "iam:UntagRole",
        "iam:PassRole", "iam:CreateServiceLinkedRole",
      ],
    )) == 0
    error_message = "The deploy role has an IAM permission it doesn't need."
  }
  assert {
    condition = alltrue([
      for statement in jsondecode(aws_iam_role_policy.deploy_iam.policy).Statement :
      statement.Condition.StringEquals["iam:PassedToService"] == "ecs-tasks.amazonaws.com"
      if statement.Action == "iam:PassRole"
    ])
    error_message = "The roles may only be handed to ECS tasks."
  }
}

run "deploy_role_and_dns" {
  command = plan

  assert {
    condition = alltrue([
      for statement in jsondecode(aws_iam_role_policy.deploy.policy).Statement :
      statement.Condition["ForAllValues:StringEquals"]["route53:ChangeResourceRecordSetsNormalizedRecordNames"] == ["api.shop-dev.internal", "api.shop-prod.internal"]
      if contains(flatten([statement.Action]), "route53:ChangeResourceRecordSets")
    ])
    error_message = "The deploy role may change the API's private names and no other DNS record."
  }
  assert {
    condition = anytrue([
      for statement in jsondecode(aws_iam_role_policy.deploy.policy).Statement :
      contains(flatten([statement.Action]), "route53:ChangeResourceRecordSets")
    ])
    error_message = "Destroying an environment removes the API's private name."
  }
}

run "task_boundary" {
  command = plan

  assert {
    condition = (
      aws_iam_policy.task_boundary.name == "shop-task-boundary" &&
      alltrue([
        for statement in jsondecode(aws_iam_policy.task_boundary.policy).Statement :
        alltrue([for action in flatten([statement.Action]) : !strcontains(action, "*")]) &&
        (statement.Resource != "*" || statement.Action == "ecr:GetAuthorizationToken")
      ])
    )
    error_message = "The boundary should name exact actions, on this project's things only."
  }
}

run "state_bucket" {
  command = plan

  assert {
    condition = (
      aws_s3_bucket.state.bucket == "shop-terraform-state-123456789012" &&
      one(aws_s3_bucket_versioning.state.versioning_configuration).status == "Enabled" &&
      one(one(aws_s3_bucket_server_side_encryption_configuration.state.rule).apply_server_side_encryption_by_default).sse_algorithm == "AES256" &&
      jsondecode(aws_s3_bucket_policy.state.policy).Statement[0].Condition.Bool["aws:SecureTransport"] == "false" &&
      aws_s3_bucket_public_access_block.state.block_public_acls &&
      aws_s3_bucket_public_access_block.state.block_public_policy &&
      aws_s3_bucket_public_access_block.state.ignore_public_acls &&
      aws_s3_bucket_public_access_block.state.restrict_public_buckets
    )
    error_message = "The state bucket should be private, encrypted and versioned."
  }
  # The bootstrap state describes the deploy role, so the deploy role must not be able to change it.
  assert {
    condition = alltrue([
      for statement in jsondecode(aws_iam_role_policy.deploy.policy).Statement :
      alltrue([
        for resource in flatten([statement.Resource]) :
        contains([
          "arn:aws:s3:::states",
          "arn:aws:s3:::states/dev/terraform.tfstate", "arn:aws:s3:::states/dev/terraform.tfstate.tflock",
          "arn:aws:s3:::states/prod/terraform.tfstate", "arn:aws:s3:::states/prod/terraform.tfstate.tflock",
        ], resource) if startswith(resource, "arn:aws:s3:::states")
      ])
    ])
    error_message = "The deploy role should reach the environments' states only."
  }
}

run "image_repositories" {
  command = plan

  assert {
    condition = toset([for repository in aws_ecr_repository.app : repository.name]) == toset([
      "shop-api", "shop-web"
    ])
    error_message = "One repository per image, shared by the environments."
  }
  assert {
    condition = alltrue([
      for policy in aws_ecr_lifecycle_policy.app : alltrue([
        for rule in jsondecode(policy.policy).rules :
        rule.selection.countType == "imageCountMoreThan" && rule.selection.countNumber == 10
      ])
    ])
    error_message = "The last 10 images should be kept."
  }
  assert {
    condition = alltrue([
      for policy in aws_ecr_lifecycle_policy.app :
      jsondecode(policy.policy).rules[0].selection.tagPrefixList == ["prod-"]
    ])
    error_message = "Deploying dev often should not delete the image production runs."
  }
}

run "longest_project_name" {
  command = plan

  variables {
    project = "a-project-with-23-chars"
  }

  assert {
    condition = (
      length(var.project) == 23 &&
      length(aws_s3_bucket.state.bucket) <= 63 &&
      length(aws_iam_role.deploy.name) <= 64
    )
    error_message = "A name is longer than AWS allows."
  }
}

run "rejects_a_project_name_that_is_too_long" {
  command = plan

  variables {
    project = "a-project-with-24-charss"
  }

  expect_failures = [var.project]
}

run "rejects_a_repository_without_owner" {
  command = plan

  variables {
    github_repository = "shop"
  }

  expect_failures = [var.github_repository]
}

run "rejects_wildcards_in_the_repository" {
  command = plan

  variables {
    github_repository = "octo-org/*"
  }

  expect_failures = [var.github_repository]
}
