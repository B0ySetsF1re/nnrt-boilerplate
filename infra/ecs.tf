# The two containers. Their images come from this environment's repositories, which infra/bootstrap
# creates and CI pushes to.

data "aws_ecr_repository" "app" {
  for_each = local.target_groups

  name = "${local.name}-${each.key}"
}

resource "aws_cloudwatch_log_group" "app" {
  for_each = local.target_groups

  name              = "/${var.project}/${var.environment}/${each.key}"
  retention_in_days = 14
}

resource "aws_ecs_cluster" "main" {
  name = local.name
}

resource "aws_ecs_cluster_capacity_providers" "main" {
  cluster_name       = aws_ecs_cluster.main.name
  capacity_providers = ["FARGATE", "FARGATE_SPOT"]

  # For one-off tasks, such as making the first admin. The services below choose for themselves.
  default_capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
  }
}

locals {
  capacity_provider = var.use_spot ? "FARGATE_SPOT" : "FARGATE"

  # A new API task may wait up to 30 seconds for the database and then creates its tables. Failed
  # health checks don't count for this long. A long migration needs more; AWS allows at most 300.
  api_start_seconds = 180

  # Every variable of apps/api/.env.example, except:
  # - TYPEORM_PASSWORD and PASSPORT_SECRET, which are secrets and passed separately below
  # - STORE_DEST, which is only for STORE_DRIVER=local
  # - PASSPORT_STRATEGY, which nothing reads
  api_environment = {
    # Together these make the API refuse to drop tables, and to sync them outside dev.
    NODE_ENV   = "production"
    DEPLOY_ENV = var.environment

    HOST        = "0.0.0.0"
    PORT        = "8080"
    PREFIX      = "/api/v1"
    APP_VERSION = var.image_tag
    # CloudFront and the load balancer. With a wrong number, all visitors share one rate limit or
    # can fake their address.
    TRUST_PROXY_HOPS = "2"

    # Where links to uploaded files point.
    CDN              = "${local.url}/api/v1/files/download"
    CORS_ORIGIN      = jsonencode([local.url])
    CORS_CREDENTIALS = "true"
    SWAGGER_MODULE   = tostring(local.is_dev)

    # 100 requests in 60 seconds per visitor, counted by each task on its own.
    THROTTLE_TTL   = "60"
    THROTTLE_LIMIT = "100"

    PASSPORT_EXPIRES = "86400" # one day, in seconds

    STORE_DRIVER    = "s3"
    S3_BUCKET       = aws_s3_bucket.uploads.id
    AWS_REGION      = var.region
    STORE_FILE_SIZE = "5000000"
    STORE_MIME_TYPE = jsonencode(["image/jpeg", "image/jpg", "image/png"])

    TYPEORM_TYPE     = "postgres"
    TYPEORM_HOST     = aws_db_instance.main.address
    TYPEORM_PORT     = "5432"
    TYPEORM_DATABASE = aws_db_instance.main.db_name
    TYPEORM_USERNAME = aws_db_instance.main.username
    # AWS's certificates, put there by the Dockerfile. The connection fails if RDS can't prove who
    # it is.
    TYPEORM_SSL    = "true"
    TYPEORM_SSL_CA = "/app/certs/rds.pem"
    TYPEORM_CACHE  = "true"
    # Off, and not errors only: a failed query is logged with its values, and signing up twice with
    # one address is a failed query that contains a password hash.
    TYPEORM_LOGGING = "false"

    TYPEORM_DROP_SCHEMA    = "false"
    TYPEORM_SYNCHRONIZE    = tostring(var.auto_sync)
    TYPEORM_MIGRATIONS_RUN = tostring(!var.auto_sync)
  }
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.api.cpu
  memory                   = var.api.memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.api.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64" # 20% cheaper than X86_64; the images are built for it
  }

  container_definitions = jsonencode([{
    name         = "api"
    image        = "${data.aws_ecr_repository.app["api"].repository_url}:${var.image_tag}"
    essential    = true
    portMappings = [{ containerPort = 8080, protocol = "tcp" }]
    environment  = [for name, value in local.api_environment : { name = name, value = value }]

    # ECS reads these when a task starts and never again.
    secrets = [
      { name = "TYPEORM_PASSWORD", valueFrom = aws_ssm_parameter.database_password.arn },
      { name = "PASSPORT_SECRET", valueFrom = aws_ssm_parameter.jwt_secret.arn },
    ]
    # So a new version of the secrets changes the task definition, which starts new tasks.
    dockerLabels = { "secrets-version" = tostring(var.secrets_version) }

    # Decides when web can find the task by its private name (network.tf).
    healthCheck = {
      command     = ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/api/v1/status/live"]
      interval    = 10
      timeout     = 5
      retries     = 3
      startPeriod = local.api_start_seconds
    }

    # Node as the first process ignores the stop signal until the app is up. A small init process
    # passes it on.
    linuxParameters = { initProcessEnabled = true }

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.app["api"].name
        awslogs-region        = var.region
        awslogs-stream-prefix = "api"
      }
    }
  }])

  # Keeps the old version until the service runs the new one, so a rollback still has it.
  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_ecs_task_definition" "web" {
  family                   = "${local.name}-web"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.web.cpu
  memory                   = var.web.memory
  execution_role_arn       = aws_iam_role.execution.arn
  # No task_role_arn: the web app does nothing in AWS.

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  container_definitions = jsonencode([{
    name         = "web"
    image        = "${data.aws_ecr_repository.app["web"].repository_url}:${var.image_tag}"
    essential    = true
    portMappings = [{ containerPort = 3000, protocol = "tcp" }]
    environment = [
      { name = "API_URL", value = "http://api.${aws_service_discovery_private_dns_namespace.main.name}:8080" },
      # In milliseconds, a little longer than the load balancer's idle_timeout. Otherwise the load
      # balancer sometimes picks a connection that is just being closed, and the visitor gets a 502.
      { name = "KEEP_ALIVE_TIMEOUT", value = tostring((aws_lb.main.idle_timeout + 5) * 1000) },
    ]

    healthCheck = {
      command     = ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:3000/healthz"]
      interval    = 10
      timeout     = 5
      retries     = 3
      startPeriod = 60
    }

    linuxParameters = { initProcessEnabled = true }

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.app["web"].name
        awslogs-region        = var.region
        awslogs-stream-prefix = "web"
      }
    }
  }])

  lifecycle {
    create_before_destroy = true
  }
}

# How a deployment goes, also with a single task: ECS starts a new one next to the old one (200%),
# waits until it is healthy, and only then takes the old one out (100%). If new tasks keep failing,
# ECS goes back to the old version and the apply fails.

resource "aws_ecs_service" "api" {
  name            = "api"
  cluster         = aws_ecs_cluster.main.arn
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = var.api.count

  capacity_provider_strategy {
    capacity_provider = local.capacity_provider
    weight            = 1
  }
  # AWS changes use_spot on a running service only with this. It also means that any change to the
  # service, count included, replaces its tasks. That goes like a deployment, so nothing is lost.
  force_new_deployment = true

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = local.api_start_seconds
  wait_for_steady_state              = true

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = aws_subnet.public[*].id
    security_groups  = [aws_security_group.api.id]
    assign_public_ip = true # without a NAT gateway, the only way to fetch the image
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.app["api"].arn
    container_name   = "api"
    container_port   = 8080
  }

  service_registries {
    registry_arn = aws_service_discovery_service.api.arn
  }

  # Things a task needs in order to start that Terraform can't see from the settings above.
  depends_on = [
    aws_ecs_cluster_capacity_providers.main,
    aws_iam_role_policy.execution,
    aws_iam_role_policy.api_uploads,
    aws_lb_listener_rule.api,
    aws_route_table_association.public,
    aws_vpc_endpoint.s3,
    aws_vpc_security_group_egress_rule.https,
    aws_vpc_security_group_egress_rule.internal,
    aws_vpc_security_group_ingress_rule.internal,
  ]
}

resource "aws_ecs_service" "web" {
  name            = "web"
  cluster         = aws_ecs_cluster.main.arn
  task_definition = aws_ecs_task_definition.web.arn
  desired_count   = var.web.count

  capacity_provider_strategy {
    capacity_provider = local.capacity_provider
    weight            = 1
  }
  force_new_deployment = true

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = 60
  wait_for_steady_state              = true

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = aws_subnet.public[*].id
    security_groups  = [aws_security_group.web.id]
    assign_public_ip = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.app["web"].arn
    container_name   = "web"
    container_port   = 3000
  }

  depends_on = [
    aws_ecs_cluster_capacity_providers.main,
    aws_iam_role_policy.execution,
    aws_lb_listener_rule.web,
    aws_route_table_association.public,
    aws_vpc_endpoint.s3,
    aws_vpc_security_group_egress_rule.https,
    aws_vpc_security_group_egress_rule.internal,
    aws_vpc_security_group_ingress_rule.internal,
  ]
}
