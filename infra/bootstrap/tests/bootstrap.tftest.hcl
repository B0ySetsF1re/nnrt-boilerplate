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
  # One value for each environment, so that the tests notice when they are mixed up.
  mock_resource "aws_iam_policy" {
    defaults = { arn = "any" }
  }
  override_resource {
    target = aws_iam_policy.task_boundary["dev"]
    values = { arn = "arn:aws:iam::123456789012:policy/shop-task-boundary-dev" }
  }
  override_resource {
    target = aws_iam_policy.task_boundary["prod"]
    values = { arn = "arn:aws:iam::123456789012:policy/shop-task-boundary-prod" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "any", id = "any" }
  }
  override_resource {
    target = aws_iam_role.deploy["dev"]
    values = { arn = "arn:aws:iam::123456789012:role/shop-deploy-dev", id = "shop-deploy-dev" }
  }
  override_resource {
    target = aws_iam_role.deploy["prod"]
    values = { arn = "arn:aws:iam::123456789012:role/shop-deploy-prod", id = "shop-deploy-prod" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::states", id = "states" }
  }
  mock_resource "aws_ecr_repository" {
    defaults = { arn = "any" }
  }
  override_resource {
    target = aws_ecr_repository.app["dev-api"]
    values = { arn = "arn:aws:ecr:us-east-1:123456789012:repository/shop-dev-api" }
  }
  override_resource {
    target = aws_ecr_repository.app["dev-web"]
    values = { arn = "arn:aws:ecr:us-east-1:123456789012:repository/shop-dev-web" }
  }
  override_resource {
    target = aws_ecr_repository.app["prod-api"]
    values = { arn = "arn:aws:ecr:us-east-1:123456789012:repository/shop-prod-api" }
  }
  override_resource {
    target = aws_ecr_repository.app["prod-web"]
    values = { arn = "arn:aws:ecr:us-east-1:123456789012:repository/shop-prod-web" }
  }
}

variables {
  project           = "shop"
  github_repository = "octo-org/shop"
}

run "github_trust" {
  command = plan

  assert {
    condition = alltrue([
      for environment in ["dev", "prod"] :
      jsondecode(aws_iam_role.deploy[environment].assume_role_policy).Statement == [{
        Effect    = "Allow"
        Action    = "sts:AssumeRoleWithWebIdentity"
        Principal = { Federated = "arn:aws:iam::123456789012:oidc-provider/created" }
        Condition = {
          StringEquals = {
            "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
            "token.actions.githubusercontent.com:sub" = "repo:octo-org/shop:environment:${environment}"
          }
        }
      }]
    ])
    error_message = "Each deploy role may be used only by its own GitHub environment of this repository."
  }
  # cd.yaml and destroy.yaml ask for 7200 seconds. AWS refuses the sign-in if the role allows less.
  assert {
    condition     = alltrue([for role in aws_iam_role.deploy : role.max_session_duration == 7200])
    error_message = "The deploy roles must allow sessions of two hours, or no deployment can sign in."
  }
  assert {
    condition = output.deploy_role_arns == {
      dev  = "arn:aws:iam::123456789012:role/shop-deploy-dev"
      prod = "arn:aws:iam::123456789012:role/shop-deploy-prod"
    }
    error_message = "Each GitHub environment needs the address of its own role."
  }
}

run "github_trust_with_ids" {
  command = plan

  variables {
    github_repository    = "octo-org@123456/shop@456789"
    create_oidc_provider = false
  }

  assert {
    condition     = strcontains(aws_iam_role.deploy["prod"].assume_role_policy, "\"repo:octo-org@123456/shop@456789:environment:prod\"")
    error_message = "Repositories made since July 2026 have ids in their name for AWS."
  }
  assert {
    condition = (
      length(aws_iam_openid_connect_provider.github) == 0 &&
      jsondecode(aws_iam_role.deploy["dev"].assume_role_policy).Statement[0].Principal.Federated == "arn:aws:iam::123456789012:oidc-provider/existing"
    )
    error_message = "An account can have GitHub's provider only once, so an existing one is reused."
  }
}

# --- What a deploy role can reach ----------------------------------------------------------------

run "environments_are_separate" {
  command = plan

  # Compares the addresses in the permissions with real-looking ones, the way AWS does: * stands for
  # any text. ENV becomes dev or prod. The first list is everything with an address that names its
  # environment.
  assert {
    condition = alltrue(flatten([
      for own, other in { dev = "prod", prod = "dev" } : [
        for address in [
          "arn:aws:s3:::states/ENV/terraform.tfstate",
          "arn:aws:s3:::states/ENV/terraform.tfstate.tflock",
          "arn:aws:s3:::shop-ENV-uploads-123456789012",
          "arn:aws:s3:::shop-ENV-uploads-123456789012/file",
          "arn:aws:secretsmanager:us-east-1:123456789012:secret:shop/ENV/generated-AbCdEf",
          "arn:aws:secretsmanager:us-east-1:123456789012:secret:shop/ENV/app-AbCdEf",
          "arn:aws:logs:us-east-1:123456789012:log-group:/shop/ENV/api",
          "arn:aws:rds:us-east-1:123456789012:db:shop-ENV",
          "arn:aws:rds:us-east-1:123456789012:subgrp:shop-ENV",
          "arn:aws:rds:us-east-1:123456789012:pg:shop-ENV",
          "arn:aws:rds:us-east-1:123456789012:snapshot:shop-ENV-final-0a1b2c3d",
          "arn:aws:ecs:us-east-1:123456789012:cluster/shop-ENV",
          "arn:aws:ecs:us-east-1:123456789012:service/shop-ENV/api",
          "arn:aws:ecs:us-east-1:123456789012:task/shop-ENV/0123",
          "arn:aws:ecs:us-east-1:123456789012:task-definition/shop-ENV-api:1",
          "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/shop-ENV/1",
          "arn:aws:elasticloadbalancing:us-east-1:123456789012:listener/app/shop-ENV/1/2",
          "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/shop-ENV-api/1",
          "arn:aws:ecr:us-east-1:123456789012:repository/shop-ENV-api",
          "arn:aws:ecr:us-east-1:123456789012:repository/shop-ENV-web",
          "arn:aws:iam::123456789012:role/shop-ENV-api",
          ] : [
          for environment, expected in { (own) = true, (other) = false } :
          anytrue([
            for pattern in flatten([
              for policy in [aws_iam_role_policy.deploy[own].policy, aws_iam_role_policy.deploy_iam[own].policy] : [
                for statement in jsondecode(policy).Statement : statement.Resource
                if statement.Effect == "Allow" && statement.Resource != "*"
              ]
            ]) : can(regex("^${replace(pattern, "*", ".*")}$", replace(address, "ENV", environment)))
          ]) == expected
        ]
      ]
    ]))
    error_message = "A deploy role must reach everything of its own environment and nothing of the other one."
  }
  # A service called shop-dev-... in production's cluster is still something in production.
  assert {
    condition = !anytrue([
      for pattern in flatten([
        for statement in jsondecode(aws_iam_role_policy.deploy["dev"].policy).Statement : statement.Resource
        if statement.Effect == "Allow" && statement.Resource != "*"
      ]) : can(regex("^${replace(pattern, "*", ".*")}$", "arn:aws:ecs:us-east-1:123456789012:service/shop-prod/shop-dev-extra"))
    ])
    error_message = "Dev must not be able to run a service in production's cluster."
  }
  # The rest has random ids or no address at all.
  assert {
    condition = alltrue([
      for policy in aws_iam_role_policy.deploy :
      toset([for s in jsondecode(policy.policy).Statement : s.Sid if s.Effect == "Allow" && s.Resource == "*"]) == toset([
        "SignInToImages", "ReadLists", "ManageNetwork", "ManageCloudFront", "ManagePrivateDns",
      ])
    ])
    error_message = "Something new applies to both environments. Limit it, or add it here on purpose."
  }
  assert {
    condition = alltrue([
      for own, other in { dev = "prod", prod = "dev" } : [
        for s in jsondecode(aws_iam_role_policy.deploy[own].policy).Statement : {
          Action = s.Action, Resource = s.Resource, Condition = s.Condition
        } if s.Sid == "KeepOutOfTheOtherEnvironment"
        ] == [{
          Action   = ["cloudfront:*", "ec2:*", "servicediscovery:*"]
          Resource = "*"
          Condition = {
            StringEquals = {
              "aws:ResourceTag/Project"     = "shop"
              "aws:ResourceTag/Environment" = other
            }
          }
      }]
    ])
    error_message = "Networks, CloudFront and private DNS of the other environment should be off limits by their tags."
  }
  assert {
    condition = alltrue(flatten([
      for policies in [aws_iam_role_policy.deploy, aws_iam_role_policy.deploy_iam] : [
        for environment, policy in policies : policy.role == "shop-deploy-${environment}"
      ]
    ]))
    error_message = "Each deploy role should get its own environment's permissions."
  }
}

run "deploy_role_cannot_take_data_out_of_a_database" {
  command = plan

  # These name a source and a new copy. AWS doesn't say whether it checks both, so production's data
  # could end up under a name that belongs to dev.
  assert {
    condition = alltrue(flatten([
      for policy in aws_iam_role_policy.deploy : [
        for action in [
          "rds:CopyDBClusterSnapshot", "rds:CopyDBSnapshot", "rds:CreateBlueGreenDeployment",
          "rds:CreateBranch", "rds:CreateDBCluster", "rds:CreateDBInstanceReadReplica",
          "rds:CreateGlobalCluster", "rds:CreateIntegration", "rds:ModifyDBClusterSnapshotAttribute",
          "rds:ModifyDBSnapshotAttribute", "rds:RestoreDBClusterFromSnapshot",
          "rds:RestoreDBInstanceFromDBSnapshot", "rds:RestoreDBInstanceToPointInTime",
          "rds:StartDBInstanceAutomatedBackupsReplication", "rds:StartExportTask",
          ] : anytrue([
            for pattern in flatten([
              for s in jsondecode(policy.policy).Statement : s.Action
              if s.Effect == "Deny" && s.Resource == "*" && !can(s.Condition)
            ]) : can(regex("^${replace(pattern, "*", ".*")}$", action))
        ])
      ]
    ]))
    error_message = "A deploy role must not be able to copy, restore, replicate, export or share a database."
  }
  assert {
    condition = !anytrue(flatten([
      for policy in aws_iam_role_policy.deploy : [
        for action in [
          "rds:AddTagsToResource", "rds:CreateDBInstance", "rds:CreateDBParameterGroup",
          "rds:CreateDBSnapshot", "rds:CreateDBSubnetGroup", "rds:DeleteDBInstance",
          "rds:DeleteDBParameterGroup", "rds:DeleteDBSubnetGroup", "rds:DescribeDBInstances",
          "rds:DescribeDBParameterGroups", "rds:DescribeDBParameters", "rds:DescribeDBSubnetGroups",
          "rds:ListTagsForResource", "rds:ModifyDBInstance", "rds:ModifyDBParameterGroup",
          "rds:ModifyDBSubnetGroup", "rds:RebootDBInstance", "rds:RemoveTagsFromResource",
          "rds:ResetDBParameterGroup",
          ] : [
          for pattern in flatten([
            for s in jsondecode(policy.policy).Statement : s.Action if s.Effect == "Deny" && !can(s.Condition)
          ]) : can(regex("^${replace(pattern, "*", ".*")}$", action))
        ]
      ]
    ]))
    error_message = "Terraform still has to create, change and destroy the environment's database, with its last snapshot."
  }
}

run "deploy_role_can_create_the_load_balancer" {
  command = plan

  # AWS asks the caller for these two since 2026, on top of what the API reference lists:
  # https://docs.aws.amazon.com/aws-managed-policy/latest/reference/ElasticLoadBalancingFullAccess.html
  assert {
    condition = alltrue([
      for policy in aws_iam_role_policy.deploy : length(setsubtract(
        ["ec2:GetSecurityGroupsForVpc", "ec2:ValidateSecurityGroupQuotasForInterface"],
        flatten([for s in jsondecode(policy.policy).Statement : s.Action if s.Effect == "Allow"]),
      )) == 0
    ])
    error_message = "Creating a load balancer needs permission to check its security groups."
  }
}

run "deploy_role_cannot_make_itself_an_administrator" {
  command = plan

  # Every statement that touches IAM applies to the environment's own roles only, which leaves out
  # the deploy roles.
  assert {
    condition = alltrue(flatten([
      for environment, policy in aws_iam_role_policy.deploy_iam : [
        for statement in jsondecode(policy.policy).Statement :
        statement.Resource == "arn:aws:iam::123456789012:role/shop-${environment}-*" || statement.Action == "iam:CreateServiceLinkedRole"
      ]
    ]))
    error_message = "A deploy role may only manage the roles of its environment."
  }
  assert {
    condition = alltrue(flatten([
      for environment, policy in aws_iam_role_policy.deploy_iam : [
        for statement in jsondecode(policy.policy).Statement :
        try(statement.Condition.StringEquals["iam:PermissionsBoundary"], "") == "arn:aws:iam::123456789012:policy/shop-task-boundary-${environment}"
        if length(setintersection(flatten([statement.Action]), [
          "iam:CreateRole", "iam:PutRolePolicy", "iam:UpdateAssumeRolePolicy",
        ])) > 0
      ]
    ]))
    error_message = "Creating a role or giving it permissions must require the environment's boundary."
  }
  assert {
    condition = alltrue([
      for policy in aws_iam_role_policy.deploy_iam : length(setintersection(
        flatten([for s in jsondecode(policy.policy).Statement : s.Action]),
        ["iam:CreateRole", "iam:PutRolePolicy"],
      )) == 2
    ])
    error_message = "It still has to be able to create the environment's roles."
  }
  # Removing or editing the boundary, or managing users and policies, would be ways around it.
  assert {
    condition = length(setsubtract(
      [
        for action in flatten([
          for policy in concat(values(aws_iam_role_policy.deploy)[*].policy, values(aws_iam_role_policy.deploy_iam)[*].policy) :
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
    error_message = "A deploy role has an IAM permission it doesn't need."
  }
  assert {
    condition = alltrue(flatten([
      for policy in aws_iam_role_policy.deploy_iam : [
        for statement in jsondecode(policy.policy).Statement :
        statement.Condition.StringEquals["iam:PassedToService"] == "ecs-tasks.amazonaws.com"
        if statement.Action == "iam:PassRole"
      ]
    ]))
    error_message = "The roles may only be handed to ECS tasks."
  }
}

run "deploy_role_and_dns" {
  command = plan

  assert {
    condition = alltrue([
      for environment, policy in aws_iam_role_policy.deploy : [
        for statement in jsondecode(policy.policy).Statement :
        statement.Condition["ForAllValues:StringEquals"]["route53:ChangeResourceRecordSetsNormalizedRecordNames"]
        if contains(flatten([statement.Action]), "route53:ChangeResourceRecordSets")
      ] == [["api.shop-${environment}.internal"]]
    ])
    error_message = "A deploy role may change its API's private name, for destroying it, and no other DNS record."
  }
}

run "deploy_role_and_images" {
  command = plan

  assert {
    condition = alltrue(flatten([
      for environment, policy in aws_iam_role_policy.deploy : [
        for action in ["ecr:PutImage", "ecr:BatchGetImage", "ecr:BatchDeleteImage"] : toset(flatten([
          for s in jsondecode(policy.policy).Statement : s.Resource if s.Effect == "Allow" && contains(flatten([s.Action]), action)
          ])) == toset([
          "arn:aws:ecr:us-east-1:123456789012:repository/shop-${environment}-api",
          "arn:aws:ecr:us-east-1:123456789012:repository/shop-${environment}-web",
        ])
      ]
    ]))
    error_message = "A deploy role should push, read and delete images of its own environment, and of no other."
  }
  # The repositories and their settings belong to this folder.
  assert {
    condition = alltrue(flatten([
      for policy in aws_iam_role_policy.deploy : [
        for action in flatten([for s in jsondecode(policy.policy).Statement : s.Action if s.Effect == "Allow"]) :
        !can(regex("^ecr:(.*\\*.*|DeleteRepository.*|.*LifecyclePolicy|PutImageTagMutability|SetRepositoryPolicy)$", action))
      ]
    ]))
    error_message = "A deployment must not be able to change or delete a repository."
  }
}

run "task_boundary" {
  command = plan

  assert {
    condition = alltrue(flatten([
      for environment, boundary in aws_iam_policy.task_boundary : [
        boundary.name == "shop-task-boundary-${environment}",
        [
          for statement in jsondecode(boundary.policy).Statement :
          alltrue([for action in flatten([statement.Action]) : !strcontains(action, "*")]) &&
          (statement.Resource != "*" || statement.Action == "ecr:GetAuthorizationToken")
        ],
      ]
    ]))
    error_message = "The boundaries should name exact actions, on this project's things only."
  }
  assert {
    condition = alltrue([
      for environment, boundary in aws_iam_policy.task_boundary : toset(flatten([
        for statement in jsondecode(boundary.policy).Statement : statement.Resource
        ])) == toset([
        "arn:aws:s3:::shop-${environment}-uploads-123456789012",
        "arn:aws:s3:::shop-${environment}-uploads-123456789012/*",
        "arn:aws:secretsmanager:us-east-1:123456789012:secret:shop/${environment}/*",
        "arn:aws:logs:us-east-1:123456789012:log-group:/shop/${environment}/*",
        "arn:aws:ecr:us-east-1:123456789012:repository/shop-${environment}-api",
        "arn:aws:ecr:us-east-1:123456789012:repository/shop-${environment}-web",
        "*",
      ])
    ])
    error_message = "Containers of one environment must never get the files, secrets or images of the other."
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
  # The bootstrap state describes the deploy roles, so they must not be able to change it.
  assert {
    condition = alltrue([
      for environment, policy in aws_iam_role_policy.deploy : toset([
        for resource in flatten([for s in jsondecode(policy.policy).Statement : s.Resource]) :
        resource if startswith(resource, "arn:aws:s3:::states")
        ]) == toset([
        "arn:aws:s3:::states",
        "arn:aws:s3:::states/${environment}/terraform.tfstate",
        "arn:aws:s3:::states/${environment}/terraform.tfstate.tflock",
      ])
    ])
    error_message = "A deploy role should reach the state of its own environment only."
  }
}

run "image_repositories" {
  command = plan

  assert {
    condition = toset([for repository in aws_ecr_repository.app : repository.name]) == toset([
      "shop-dev-api", "shop-dev-web", "shop-prod-api", "shop-prod-web",
    ])
    error_message = "Each environment needs its own repository for each image."
  }
  # Otherwise a tag that is already deployed could be given to another image.
  assert {
    condition     = alltrue([for repository in aws_ecr_repository.app : repository.image_tag_mutability == "IMMUTABLE"])
    error_message = "A tag should always mean the same image."
  }
  assert {
    condition = (
      toset([for policy in aws_ecr_lifecycle_policy.app : policy.repository]) == toset([for repository in aws_ecr_repository.app : repository.name]) &&
      alltrue([
        for policy in aws_ecr_lifecycle_policy.app : [
          for rule in jsondecode(policy.policy).rules :
          "${rule.selection.tagStatus} ${join(",", try(rule.selection.tagPatternList, []))} ${rule.selection.countType} ${rule.selection.countNumber}"
        ] == ["tagged * imageCountMoreThan 10", "untagged  sinceImagePushed 1"]
      ])
    )
    error_message = "Every repository should keep its last 10 images, and not what deleted ones leave behind."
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
      alltrue([for repository in aws_ecr_repository.app : length(repository.name) <= 256]) &&
      alltrue([for role in aws_iam_role.deploy : length(role.name) <= 64])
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
