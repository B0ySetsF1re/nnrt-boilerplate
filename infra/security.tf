# Who may connect to whom, and what the containers may do in AWS.

# --- Security groups ---

resource "aws_security_group" "load_balancer" {
  name        = "${local.name}-load-balancer"
  description = "Load balancer"
  vpc_id      = aws_vpc.main.id
}

resource "aws_security_group" "api" {
  name        = "${local.name}-api"
  description = "API tasks"
  vpc_id      = aws_vpc.main.id
}

resource "aws_security_group" "web" {
  name        = "${local.name}-web"
  description = "Web tasks"
  vpc_id      = aws_vpc.main.id
}

resource "aws_security_group" "database" {
  name        = "${local.name}-database"
  description = "Postgres"
  vpc_id      = aws_vpc.main.id
}

locals {
  # Every connection inside the VPC. Each one becomes a rule on both ends.
  connections = {
    load_balancer_to_api = {
      from = aws_security_group.load_balancer.id, to = aws_security_group.api.id, port = 8080
    }
    load_balancer_to_web = {
      from = aws_security_group.load_balancer.id, to = aws_security_group.web.id, port = 3000
    }
    web_to_api = {
      from = aws_security_group.web.id, to = aws_security_group.api.id, port = 8080
    }
    api_to_database = {
      from = aws_security_group.api.id, to = aws_security_group.database.id, port = 5432
    }
  }
}

resource "aws_vpc_security_group_ingress_rule" "internal" {
  for_each = local.connections

  description                  = replace(each.key, "_", " ")
  security_group_id            = each.value.to
  referenced_security_group_id = each.value.from
  ip_protocol                  = "tcp"
  from_port                    = each.value.port
  to_port                      = each.value.port
}

resource "aws_vpc_security_group_egress_rule" "internal" {
  for_each = local.connections

  description                  = replace(each.key, "_", " ")
  security_group_id            = each.value.from
  referenced_security_group_id = each.value.to
  ip_protocol                  = "tcp"
  from_port                    = each.value.port
  to_port                      = each.value.port
}

# For images, secrets, logs, S3 and any API a project calls over HTTPS. AWS publishes no short list
# of addresses for these. Another port, such as one for sending mail, needs its own rule.
#trivy:ignore:AWS-0104
resource "aws_vpc_security_group_egress_rule" "https" {
  for_each = { api = aws_security_group.api.id, web = aws_security_group.web.id }

  description       = "HTTPS to anywhere"
  security_group_id = each.value
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

data "aws_ec2_managed_prefix_list" "cloudfront" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

# The list of CloudFront's addresses, kept up to date by AWS. It covers everyone's CloudFront, not
# only ours, which is why the listener also checks a secret header (alb.tf).
# It counts as 55 of the 60 rules a security group can have, so a second port wouldn't fit.
resource "aws_vpc_security_group_ingress_rule" "cloudfront" {
  description       = "CloudFront"
  security_group_id = aws_security_group.load_balancer.id
  prefix_list_id    = data.aws_ec2_managed_prefix_list.cloudfront.id
  ip_protocol       = "tcp"
  from_port         = aws_lb_listener.main.port
  to_port           = aws_lb_listener.main.port
}

# --- Roles ---
# The deploy role can only create roles with these names and this boundary: see infra/bootstrap.

locals {
  task_boundary_arn = "arn:${data.aws_partition.current.partition}:iam::${data.aws_caller_identity.current.account_id}:policy/${var.project}-task-boundary-${var.environment}"

  assumed_by_tasks = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
    }]
  })
}

# Used by ECS to start both tasks. The code in the containers can't use it.
resource "aws_iam_role" "execution" {
  name                 = "${local.name}-execution"
  assume_role_policy   = local.assumed_by_tasks
  permissions_boundary = local.task_boundary_arn
}

resource "aws_iam_role_policy" "execution" {
  name = "start-tasks"
  role = aws_iam_role.execution.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        # AWS can't limit this one. It only signs in; pulling needs the next statement.
        Action   = "ecr:GetAuthorizationToken"
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"]
        Resource = [for repository in data.aws_ecr_repository.app : repository.arn]
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = [for group in aws_cloudwatch_log_group.app : "${group.arn}:*"]
      },
      {
        Effect   = "Allow"
        Action   = "secretsmanager:GetSecretValue"
        Resource = concat([aws_secretsmanager_secret_version.generated.secret_arn], aws_secretsmanager_secret_version.app[*].secret_arn)
      },
    ]
  })
}

# Used by the API's own code. The web task has no such role.
resource "aws_iam_role" "api" {
  name                 = "${local.name}-api"
  assume_role_policy   = local.assumed_by_tasks
  permissions_boundary = local.task_boundary_arn
}

resource "aws_iam_role_policy" "api_uploads" {
  name = "uploads"
  role = aws_iam_role.api.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload"]
        Resource = "${aws_s3_bucket.uploads.arn}/*"
      },
      {
        # Without it S3 answers 403 instead of 404 for a missing file, and the API would answer 500.
        Effect   = "Allow"
        Action   = ["s3:ListBucket"]
        Resource = aws_s3_bucket.uploads.arn
      },
    ]
  })
}
