# What has to exist before the first deployment: a place for Terraform's state, the image
# repositories, and the roles GitHub deploys with. Applied by hand, once per AWS account, by an
# administrator. It covers both environments.

data "aws_caller_identity" "current" {}

data "aws_partition" "current" {}

locals {
  account_id = data.aws_caller_identity.current.account_id
  partition  = data.aws_partition.current.partition

  # Names of this project in one region and account, such as arn:aws:ecs:us-east-1:1234:
  regional = { for service in ["ecr", "ecs", "elasticloadbalancing", "logs", "rds", "ssm"] :
    service => "arn:${local.partition}:${service}:${var.region}:${local.account_id}"
  }

  # Everything infra/ creates for an environment is called <project>-<environment>... The deploy
  # roles below are not, so permissions for these names never include a deploy role itself.
  environments = {
    dev = {
      name          = "${var.project}-dev"
      upload_bucket = "arn:${local.partition}:s3:::${var.project}-dev-uploads-${local.account_id}"
      other         = "prod"
    }
    prod = {
      name          = "${var.project}-prod"
      upload_bucket = "arn:${local.partition}:s3:::${var.project}-prod-uploads-${local.account_id}"
      other         = "dev"
    }
  }
}

# --- Terraform state ---

resource "aws_s3_bucket" "state" {
  # Bucket names are shared by all AWS customers, so the account id makes this one unique.
  bucket = "${var.project}-terraform-state-${local.account_id}"

  # Without its state, Terraform no longer knows what it created.
  lifecycle {
    prevent_destroy = true
  }
}

# A way back if a state gets damaged.
resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "state" {
  bucket = aws_s3_bucket.state.id

  rule {
    id     = "old-versions"
    status = "Enabled"
    filter {}

    noncurrent_version_expiration {
      noncurrent_days = 90
    }
  }

  depends_on = [aws_s3_bucket_versioning.state]
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket = aws_s3_bucket.state.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# With Amazon's own key. A key of our own costs $1 a month and protects against nobody new: the
# deploy role would need permission for it too.
#trivy:ignore:AWS-0132
resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_policy" "state" {
  bucket = aws_s3_bucket.state.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "OnlyHttps"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [aws_s3_bucket.state.arn, "${aws_s3_bucket.state.arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })

  # S3 refuses two changes to a bucket's access at the same moment.
  depends_on = [aws_s3_bucket_public_access_block.state]
}

# --- Images ---

resource "aws_ecr_repository" "app" {
  for_each = toset(["api", "web"])

  name = "${var.project}-${each.key}"
  # A tag always means the same image, so going back to an older tag really goes back. Pushing a tag
  # again fails: a deployment that is repeated has to skip the build.
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecr_lifecycle_policy" "app" {
  for_each = aws_ecr_repository.app

  repository = each.value.name

  # Both environments use the same repositories, with the tags dev-<commit> and prod-<commit>. One
  # rule for all would let ten deployments of one environment delete the image the other one runs,
  # which then couldn't start another task. Images with any other tag are never deleted.
  policy = jsonencode({
    rules = [
      {
        rulePriority = 1
        description  = "Keep the last 10 production images"
        selection = {
          tagStatus     = "tagged"
          tagPrefixList = ["prod-"]
          countType     = "imageCountMoreThan"
          countNumber   = 10
        }
        action = { type = "expire" }
      },
      {
        rulePriority = 2
        description  = "Keep the last 10 dev images"
        selection = {
          tagStatus     = "tagged"
          tagPrefixList = ["dev-"]
          countType     = "imageCountMoreThan"
          countNumber   = 10
        }
        action = { type = "expire" }
      },
      {
        # Some builds push an image in several parts, and only the whole has the tag. AWS keeps the
        # parts for as long as the whole exists.
        rulePriority = 3
        description  = "Delete what is left of deleted images"
        selection = {
          tagStatus   = "untagged"
          countType   = "sinceImagePushed"
          countUnit   = "days"
          countNumber = 1
        }
        action = { type = "expire" }
      },
    ]
  })
}

# --- Signing in from GitHub, without stored AWS keys ---

resource "aws_iam_openid_connect_provider" "github" {
  count = var.create_oidc_provider ? 1 : 0

  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_openid_connect_provider" "github" {
  count = var.create_oidc_provider ? 0 : 1

  url = "https://token.actions.githubusercontent.com"
}

# One role for each environment. Dev usually deploys from any branch, so whoever can push a branch can
# use its role. That must not be a way into production.
resource "aws_iam_role" "deploy" {
  for_each = local.environments

  name        = "${var.project}-deploy-${each.key}"
  description = "GitHub Actions deploys ${each.value.name} with this role"

  # Only workflow jobs that run in this GitHub environment of the repository. Who may start those,
  # and from which branch, is set in GitHub.
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = "sts:AssumeRoleWithWebIdentity"
      Principal = {
        Federated = one(concat(
          aws_iam_openid_connect_provider.github[*].arn,
          data.aws_iam_openid_connect_provider.github[*].arn,
        ))
      }
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
          "token.actions.githubusercontent.com:sub" = "repo:${var.github_repository}:environment:${each.key}"
        }
      }
    }]
  })
}

# --- What a deploy role may do with IAM ---
#
# infra/ needs roles for its containers, so a deploy role must create roles and write their
# permissions. On its own that would make it an administrator: it could create a role that may do
# everything, and then use it. The boundary stops that. It is the most a role can ever do, whatever
# its own policy says, and a deploy role can only touch roles that have the boundary of its
# environment. It can't change the boundary, remove it from a role, or change its own permissions.
#
# If the containers need something new in AWS, such as sending email, add it here and apply this
# folder first. Then give it to the role in infra/security.tf.

resource "aws_iam_policy" "task_boundary" {
  for_each = local.environments

  name        = "${var.project}-task-boundary-${each.key}"
  description = "The most that the containers of ${each.value.name} can be allowed to do"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload"]
        Resource = "${each.value.upload_bucket}/*"
      },
      {
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = each.value.upload_bucket
      },
      {
        Effect   = "Allow"
        Action   = "ssm:GetParameters"
        Resource = "${local.regional.ssm}:parameter/${var.project}/${each.key}/*"
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${local.regional.logs}:log-group:/${var.project}/${each.key}/*"
      },
      {
        Effect   = "Allow"
        Action   = "ecr:GetAuthorizationToken"
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"]
        Resource = [for repository in aws_ecr_repository.app : repository.arn]
      },
    ]
  })
}

resource "aws_iam_role_policy" "deploy_iam" {
  for_each = local.environments

  name = "iam"
  role = aws_iam_role.deploy[each.key].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "ChangeRolesOnlyWithTheBoundary"
        Effect = "Allow"
        Action = [
          "iam:CreateRole", "iam:PutRolePolicy", "iam:DeleteRolePolicy", "iam:UpdateAssumeRolePolicy",
        ]
        Resource  = "arn:${local.partition}:iam::${local.account_id}:role/${each.value.name}-*"
        Condition = { StringEquals = { "iam:PermissionsBoundary" = aws_iam_policy.task_boundary[each.key].arn } }
      },
      {
        Sid    = "ReadTagAndDeleteRoles"
        Effect = "Allow"
        Action = [
          "iam:DeleteRole", "iam:GetRole", "iam:GetRolePolicy", "iam:ListAttachedRolePolicies",
          "iam:ListInstanceProfilesForRole", "iam:ListRolePolicies", "iam:TagRole", "iam:UntagRole",
        ]
        Resource = "arn:${local.partition}:iam::${local.account_id}:role/${each.value.name}-*"
      },
      {
        Sid       = "GiveRolesToTasksOnly"
        Effect    = "Allow"
        Action    = "iam:PassRole"
        Resource  = "arn:${local.partition}:iam::${local.account_id}:role/${each.value.name}-*"
        Condition = { StringEquals = { "iam:PassedToService" = "ecs-tasks.amazonaws.com" } }
      },
      {
        # In a new account, AWS creates a role for each of these services on first use, and asks for
        # this permission. Their permissions are fixed by AWS.
        Sid      = "LetServicesCreateTheirOwnRoles"
        Effect   = "Allow"
        Action   = "iam:CreateServiceLinkedRole"
        Resource = "arn:${local.partition}:iam::${local.account_id}:role/aws-service-role/*"
        Condition = {
          StringEquals = {
            "iam:AWSServiceName" = [
              "ecs.amazonaws.com", "elasticloadbalancing.amazonaws.com", "rds.amazonaws.com",
            ]
          }
        }
      },
    ]
  })
}

# --- What a deploy role may do elsewhere ---
#
# Limited to the names of its environment wherever AWS puts the name into a resource's address.
# Networks, CloudFront and private DNS have random ids there. For those, the last statement below
# forbids whatever is tagged as the other environment. infra/ gives everything it creates these tags.
#
# So the two environments are kept apart, but not completely. AWS has no way to limit everything: a
# dev job could still remove the tags from production's private DNS, or start its own container in
# production's network. The role can also change the networks, CloudFront and private DNS of other
# projects in the account. If that matters, use separate AWS accounts.
#
# There is no sts:AssumeRole and no AWS managed policy such as PowerUserAccess, which includes it.
# With it, the role could switch to any role that trusts the whole account, such as the ones CDK
# creates.

resource "aws_iam_role_policy" "deploy" {
  for_each = local.environments

  name = "deploy"
  role = aws_iam_role.deploy[each.key].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        # Shows the names of all states, not what is in them.
        Sid      = "FindStates"
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = aws_s3_bucket.state.arn
      },
      {
        # Not the state of this folder either: it describes the deploy roles.
        Sid      = "ReadAndWriteState"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject"]
        Resource = "${aws_s3_bucket.state.arn}/${each.key}/terraform.tfstate"
      },
      {
        Sid      = "LockState"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = "${aws_s3_bucket.state.arn}/${each.key}/terraform.tfstate.tflock"
      },
      {
        Sid      = "SignInToImages"
        Effect   = "Allow"
        Action   = "ecr:GetAuthorizationToken"
        Resource = "*"
      },
      {
        # Both environments share the repositories, and AWS can't limit any of this to some tags. So
        # there is no permission to delete, and the repositories refuse to change an existing tag.
        Sid    = "PushImages"
        Effect = "Allow"
        Action = [
          "ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:CompleteLayerUpload",
          "ecr:DescribeImages", "ecr:DescribeRepositories", "ecr:GetDownloadUrlForLayer",
          "ecr:InitiateLayerUpload", "ecr:ListTagsForResource", "ecr:PutImage", "ecr:UploadLayerPart",
        ]
        Resource = [for repository in aws_ecr_repository.app : repository.arn]
      },
      {
        # The part after the last colon starts with the type: cluster/<name>, targetgroup/<name>/<id>.
        Sid    = "ManageThisEnvironment"
        Effect = "Allow"
        Action = ["ecs:*", "elasticloadbalancing:*", "logs:*", "rds:*", "ssm:*"]
        Resource = [
          "${local.regional.ecs}:cluster/${each.value.name}",
          "${local.regional.ecs}:*/${each.value.name}/*",
          "${local.regional.ecs}:task-definition/${each.value.name}-*",
          "${local.regional.elasticloadbalancing}:*/${each.value.name}/*",
          "${local.regional.elasticloadbalancing}:targetgroup/${each.value.name}-*",
          "${local.regional.logs}:log-group:/${var.project}/${each.key}/*",
          "${local.regional.rds}:*:${each.value.name}",
          "${local.regional.rds}:*:${each.value.name}-final-*",
          # RDS wants permission for its own default option group too.
          "${local.regional.rds}:og:default:*",
          "${local.regional.ssm}:parameter/${var.project}/${each.key}/*",
        ]
      },
      {
        Sid      = "ManageUploads"
        Effect   = "Allow"
        Action   = "s3:*"
        Resource = [each.value.upload_bucket, "${each.value.upload_bucket}/*"]
      },
      {
        # AWS can't limit these to names. The two checks on security groups are part of creating a
        # load balancer.
        Sid    = "ReadLists"
        Effect = "Allow"
        Action = [
          "ec2:Describe*", "ec2:GetManagedPrefixListEntries", "ec2:GetSecurityGroupsForVpc",
          "ec2:ValidateSecurityGroupQuotasForInterface", "ecs:DeregisterTaskDefinition",
          "ecs:DescribeTaskDefinition", "elasticloadbalancing:Describe*", "logs:DescribeLogGroups",
          "rds:Describe*", "ssm:DescribeParameters",
        ]
        Resource = "*"
      },
      {
        Sid    = "ManageNetwork"
        Effect = "Allow"
        Action = [
          "ec2:AssociateRouteTable", "ec2:AttachInternetGateway", "ec2:AuthorizeSecurityGroupEgress",
          "ec2:AuthorizeSecurityGroupIngress", "ec2:CreateInternetGateway", "ec2:CreateRoute",
          "ec2:CreateRouteTable", "ec2:CreateSecurityGroup", "ec2:CreateSubnet", "ec2:CreateTags",
          "ec2:CreateVpc", "ec2:CreateVpcEndpoint", "ec2:DeleteInternetGateway", "ec2:DeleteRoute",
          "ec2:DeleteRouteTable", "ec2:DeleteSecurityGroup", "ec2:DeleteSubnet", "ec2:DeleteTags",
          "ec2:DeleteVpc", "ec2:DeleteVpcEndpoints", "ec2:DetachInternetGateway",
          "ec2:DisassociateRouteTable", "ec2:ModifySecurityGroupRules", "ec2:ModifySubnetAttribute",
          "ec2:ModifyVpcAttribute", "ec2:ModifyVpcEndpoint", "ec2:ReplaceRoute",
          "ec2:ReplaceRouteTableAssociation", "ec2:RevokeSecurityGroupEgress",
          "ec2:RevokeSecurityGroupIngress",
        ]
        Resource = "*"
      },
      {
        Sid    = "ManageCloudFront"
        Effect = "Allow"
        Action = [
          "cloudfront:CreateDistribution", "cloudfront:DeleteDistribution",
          "cloudfront:GetDistribution", "cloudfront:ListTagsForResource", "cloudfront:TagResource",
          "cloudfront:UntagResource", "cloudfront:UpdateDistribution",
        ]
        Resource = "*"
      },
      {
        # Cloud Map keeps the private names in Route 53.
        Sid    = "ManagePrivateDns"
        Effect = "Allow"
        Action = [
          "servicediscovery:*", "route53:CreateHostedZone", "route53:DeleteHostedZone",
          "route53:GetHostedZone", "route53:ListHostedZonesByName",
        ]
        Resource = "*"
      },
      {
        # The API's private name and no other DNS record, whichever domains the account has.
        Sid      = "RemovePrivateName"
        Effect   = "Allow"
        Action   = "route53:ChangeResourceRecordSets"
        Resource = "arn:${local.partition}:route53:::hostedzone/*"
        Condition = {
          "ForAllValues:StringEquals" = {
            "route53:ChangeResourceRecordSetsNormalizedRecordNames" = ["api.${each.value.name}.internal"]
          }
        }
      },
      {
        # Wins over everything above. Lists are not affected: they have no tags.
        Sid      = "KeepOutOfTheOtherEnvironment"
        Effect   = "Deny"
        Action   = ["cloudfront:*", "ec2:*", "servicediscovery:*"]
        Resource = "*"
        Condition = {
          StringEquals = {
            "aws:ResourceTag/Project"     = var.project
            "aws:ResourceTag/Environment" = each.value.other
          }
        }
      },
    ]
  })
}
