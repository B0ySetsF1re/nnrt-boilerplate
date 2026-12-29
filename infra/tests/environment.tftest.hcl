# Plans the environment with made-up AWS answers: no account, no credentials, nothing is created.
# Run in infra/: terraform init -backend=false && terraform test

mock_provider "aws" {
  # A plan normally shows generated values, such as ARNs, as unknown. The types listed here get
  # these values instead, so that the tests can read what depends on them. Where there are several of
  # a type, each one gets its own value further down. Otherwise the tests couldn't tell them apart.
  override_during = plan

  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
  mock_data "aws_partition" {
    defaults = { partition = "aws", dns_suffix = "amazonaws.com" }
  }
  mock_data "aws_availability_zones" {
    defaults = { names = ["us-east-1a", "us-east-1b", "us-east-1c"] }
  }
  mock_data "aws_ec2_managed_prefix_list" {
    defaults = { id = "pl-cloudfront" }
  }
  mock_data "aws_ecr_repository" {
    defaults = {
      arn            = "any"
      repository_url = "any"
    }
  }

  mock_resource "aws_vpc" {
    defaults = { id = "vpc-main" }
  }
  mock_resource "aws_internet_gateway" {
    defaults = { id = "igw-main" }
  }
  mock_resource "aws_route_table" {
    defaults = { id = "rtb-public" }
  }
  mock_resource "aws_subnet" {
    defaults = { id = "any" }
  }
  mock_resource "aws_security_group" {
    defaults = { id = "any" }
  }
  mock_resource "aws_lb" {
    defaults = {
      arn      = "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/shop/1"
      dns_name = "shop.us-east-1.elb.amazonaws.com"
    }
  }
  mock_resource "aws_lb_listener" {
    defaults = {
      arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:listener/app/shop/1/2"
    }
  }
  mock_resource "aws_lb_target_group" {
    defaults = {
      arn = "any"
    }
  }
  mock_resource "aws_cloudfront_distribution" {
    defaults = { domain_name = "d111111abcdef8.cloudfront.net" }
  }
  mock_resource "aws_db_instance" {
    defaults = { address = "shop.abc.us-east-1.rds.amazonaws.com" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::uploads", id = "uploads" }
  }
  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "any" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "any", id = "any" }
  }
  mock_resource "aws_ecs_cluster" {
    defaults = { arn = "arn:aws:ecs:us-east-1:123456789012:cluster/shop", id = "shop" }
  }
  mock_resource "aws_ecs_task_definition" {
    defaults = { arn = "any" }
  }
  mock_resource "aws_secretsmanager_secret_version" {
    defaults = { secret_arn = "any" }
  }
  mock_resource "aws_service_discovery_service" {
    defaults = { arn = "arn:aws:servicediscovery:us-east-1:123456789012:service/srv-1" }
  }

  override_data {
    target = data.aws_ecr_repository.app["api"]
    values = {
      arn            = "arn:aws:ecr:us-east-1:123456789012:repository/shop-dev-api"
      repository_url = "123456789012.dkr.ecr.us-east-1.amazonaws.com/shop-dev-api"
    }
  }
  override_data {
    target = data.aws_ecr_repository.app["web"]
    values = {
      arn            = "arn:aws:ecr:us-east-1:123456789012:repository/shop-dev-web"
      repository_url = "123456789012.dkr.ecr.us-east-1.amazonaws.com/shop-dev-web"
    }
  }
  override_resource {
    target = aws_subnet.public[0]
    values = {
      id = "subnet-public-1"
    }
  }
  override_resource {
    target = aws_subnet.public[1]
    values = {
      id = "subnet-public-2"
    }
  }
  override_resource {
    target = aws_subnet.database[0]
    values = {
      id = "subnet-database-1"
    }
  }
  override_resource {
    target = aws_subnet.database[1]
    values = {
      id = "subnet-database-2"
    }
  }
  override_resource {
    target = aws_security_group.load_balancer
    values = {
      id = "sg-load-balancer"
    }
  }
  override_resource {
    target = aws_security_group.api
    values = {
      id = "sg-api"
    }
  }
  override_resource {
    target = aws_security_group.web
    values = {
      id = "sg-web"
    }
  }
  override_resource {
    target = aws_security_group.database
    values = {
      id = "sg-database"
    }
  }
  override_resource {
    target = aws_lb_target_group.app["api"]
    values = {
      arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/api/1"
    }
  }
  override_resource {
    target = aws_lb_target_group.app["web"]
    values = {
      arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/web/1"
    }
  }
  override_resource {
    target = aws_cloudwatch_log_group.app["api"]
    values = {
      arn = "arn:aws:logs:us-east-1:123456789012:log-group:api"
    }
  }
  override_resource {
    target = aws_cloudwatch_log_group.app["web"]
    values = {
      arn = "arn:aws:logs:us-east-1:123456789012:log-group:web"
    }
  }
  override_resource {
    target = aws_iam_role.execution
    values = {
      arn = "arn:aws:iam::123456789012:role/execution"
      id  = "execution"
    }
  }
  override_resource {
    target = aws_iam_role.api
    values = {
      arn = "arn:aws:iam::123456789012:role/api"
      id  = "api"
    }
  }
  override_resource {
    target = aws_ecs_task_definition.api
    values = {
      arn = "arn:aws:ecs:us-east-1:123456789012:task-definition/api:1"
    }
  }
  override_resource {
    target = aws_ecs_task_definition.web
    values = {
      arn = "arn:aws:ecs:us-east-1:123456789012:task-definition/web:1"
    }
  }
  override_resource {
    target = aws_secretsmanager_secret_version.generated
    values = {
      secret_arn = "arn:aws:secretsmanager:us-east-1:123456789012:secret:shop/dev/generated-AbCdEf"
    }
  }
  override_resource {
    target = aws_secretsmanager_secret_version.app
    values = {
      secret_arn = "arn:aws:secretsmanager:us-east-1:123456789012:secret:shop/dev/app-AbCdEf"
    }
  }
}

mock_provider "random" {
  override_during = plan

  mock_resource "random_password" {
    defaults = { result = "origin-header-value" }
  }
  mock_resource "random_id" {
    defaults = { hex = "0a1b2c3d" }
  }
}

# A small dev environment. The runs below change what they are about.
variables {
  project             = "shop"
  region              = "us-east-1"
  image_tag           = "abc123"
  environment         = "dev"
  api                 = { cpu = 256, memory = 512, count = 1 }
  web                 = { cpu = 256, memory = 512, count = 1 }
  use_spot            = true
  auto_sync           = true
  deletion_protection = false
  secrets_version     = 1
  app_secret_names    = []
}

run "tfvars" {
  module {
    source = "./tests/tfvars"
  }
}

# --- What each environment gets, with its real settings file -------------------------------------

run "dev" {
  command = plan

  variables {
    environment         = run.tfvars.dev.environment
    api                 = run.tfvars.dev.api
    web                 = run.tfvars.dev.web
    use_spot            = run.tfvars.dev.use_spot
    auto_sync           = run.tfvars.dev.auto_sync
    deletion_protection = run.tfvars.dev.deletion_protection
    secrets_version     = run.tfvars.dev.secrets_version
  }

  assert {
    condition = alltrue([
      for service in [aws_ecs_service.api, aws_ecs_service.web] :
      one(service.capacity_provider_strategy).capacity_provider == "FARGATE_SPOT"
    ])
    error_message = "Dev should run on Spot."
  }
  assert {
    condition = tomap({
      for item in jsondecode(aws_ecs_task_definition.api.container_definitions)[0].environment :
      item.name => item.value
      if can(regex("^(NODE_ENV|DEPLOY_ENV|SWAGGER_MODULE|TYPEORM_(DROP|SYNC|MIG).*)$", item.name))
      }) == tomap({
      NODE_ENV               = "production"
      DEPLOY_ENV             = "dev"
      SWAGGER_MODULE         = "true"
      TYPEORM_DROP_SCHEMA    = "false"
      TYPEORM_SYNCHRONIZE    = "true"
      TYPEORM_MIGRATIONS_RUN = "false"
    })
    error_message = "Dev should sync its tables, run no migrations, never drop, and show the API docs."
  }
  # Cloud Map refuses to delete a name while ECS is still removing the last task from it.
  assert {
    condition     = aws_service_discovery_service.api.force_destroy
    error_message = "Destroying dev should not depend on how fast ECS cleans up."
  }
  assert {
    condition = (
      !aws_db_instance.main.deletion_protection &&
      aws_db_instance.main.skip_final_snapshot &&
      !aws_lb.main.enable_deletion_protection &&
      aws_s3_bucket.uploads.force_destroy
    )
    error_message = "Destroying dev should leave nothing behind and need no extra step."
  }
}

run "prod" {
  command = plan

  variables {
    environment         = run.tfvars.prod.environment
    api                 = run.tfvars.prod.api
    web                 = run.tfvars.prod.web
    use_spot            = run.tfvars.prod.use_spot
    auto_sync           = run.tfvars.prod.auto_sync
    deletion_protection = run.tfvars.prod.deletion_protection
    secrets_version     = run.tfvars.prod.secrets_version
  }

  assert {
    condition = alltrue([
      for service in [aws_ecs_service.api, aws_ecs_service.web] :
      one(service.capacity_provider_strategy).capacity_provider == "FARGATE"
    ])
    error_message = "Production should run on demand, not on Spot."
  }
  assert {
    condition = tomap({
      for item in jsondecode(aws_ecs_task_definition.api.container_definitions)[0].environment :
      item.name => item.value
      if can(regex("^(NODE_ENV|DEPLOY_ENV|SWAGGER_MODULE|TYPEORM_(DROP|SYNC|MIG).*)$", item.name))
      }) == tomap({
      NODE_ENV               = "production"
      DEPLOY_ENV             = "prod"
      SWAGGER_MODULE         = "false"
      TYPEORM_DROP_SCHEMA    = "false"
      TYPEORM_SYNCHRONIZE    = "false"
      TYPEORM_MIGRATIONS_RUN = "true"
    })
    error_message = "Production should run migrations, never sync or drop, and hide the API docs."
  }
  assert {
    condition = (
      aws_db_instance.main.deletion_protection &&
      !aws_db_instance.main.skip_final_snapshot &&
      aws_db_instance.main.final_snapshot_identifier == "shop-prod-final-0a1b2c3d" &&
      aws_db_instance.main.backup_retention_period == 7 &&
      aws_lb.main.enable_deletion_protection
    )
    error_message = "Production should have deletion protection, a final snapshot and 7 days of backups."
  }
  assert {
    condition     = { for app, repository in data.aws_ecr_repository.app : app => repository.name } == { api = "shop-prod-api", web = "shop-prod-web" }
    error_message = "Production should run images from its own repositories, which dev can't push to."
  }
  assert {
    condition = alltrue([
      for role in [aws_iam_role.execution, aws_iam_role.api] : (
        role.permissions_boundary == "arn:aws:iam::123456789012:policy/shop-task-boundary-prod" &&
        startswith(role.name, "shop-prod-")
      )
    ])
    error_message = "Production's roles need production's boundary, or its deploy role may not create them."
  }
  assert {
    condition     = !aws_s3_bucket.uploads.force_destroy
    error_message = "Production's uploads bucket should not be destroyed while it holds files."
  }
}

run "prod_without_protection_still_keeps_its_data" {
  command = plan

  variables {
    environment         = "prod"
    auto_sync           = false
    deletion_protection = false
  }

  assert {
    condition = (
      !aws_db_instance.main.skip_final_snapshot &&
      aws_db_instance.main.backup_retention_period == 7 &&
      !aws_s3_bucket.uploads.force_destroy
    )
    error_message = "Turning protection off allows destroying production, but not losing its data silently."
  }
}

# --- Containers ----------------------------------------------------------------------------------

run "api_container" {
  command = plan

  assert {
    condition = tomap({
      for item in jsondecode(aws_ecs_task_definition.api.container_definitions)[0].environment :
      item.name => item.value
      }) == tomap({
      NODE_ENV               = "production"
      DEPLOY_ENV             = "dev"
      HOST                   = "0.0.0.0"
      PORT                   = "8080"
      PREFIX                 = "/api/v1"
      TRUST_PROXY_HOPS       = "2"
      APP_VERSION            = "abc123"
      CDN                    = "https://d111111abcdef8.cloudfront.net/api/v1/files/download"
      THROTTLE_TTL           = "60"
      THROTTLE_LIMIT         = "100"
      CORS_CREDENTIALS       = "true"
      CORS_ORIGIN            = "[\"https://d111111abcdef8.cloudfront.net\"]"
      SWAGGER_MODULE         = "true"
      PASSPORT_EXPIRES       = "86400"
      STORE_DRIVER           = "s3"
      S3_BUCKET              = "uploads"
      AWS_REGION             = "us-east-1"
      STORE_FILE_SIZE        = "5000000"
      STORE_MIME_TYPE        = "[\"image/jpeg\",\"image/jpg\",\"image/png\"]"
      TYPEORM_TYPE           = "postgres"
      TYPEORM_HOST           = "shop.abc.us-east-1.rds.amazonaws.com"
      TYPEORM_PORT           = "5432"
      TYPEORM_DATABASE       = "app"
      TYPEORM_USERNAME       = "app"
      TYPEORM_SSL            = "true"
      TYPEORM_SSL_CA         = "/app/certs/rds.pem"
      TYPEORM_CACHE          = "true"
      TYPEORM_LOGGING        = "false"
      TYPEORM_DROP_SCHEMA    = "false"
      TYPEORM_SYNCHRONIZE    = "true"
      TYPEORM_MIGRATIONS_RUN = "false"
    })
    error_message = "The API's environment differs from what apps/api/.env.example and startup.ts expect."
  }
  assert {
    condition = (
      jsondecode(aws_ecs_task_definition.api.container_definitions)[0].linuxParameters.initProcessEnabled &&
      jsondecode(aws_ecs_task_definition.api.container_definitions)[0].portMappings[0].containerPort == 8080 &&
      strcontains(join(" ", jsondecode(aws_ecs_task_definition.api.container_definitions)[0].healthCheck.command), ":8080/api/v1/status/live") &&
      endswith(jsondecode(aws_ecs_task_definition.api.container_definitions)[0].image, ":abc123")
    )
    error_message = "The API container needs an init process, port 8080, its health check and the requested image."
  }
  assert {
    condition     = one(aws_ecs_task_definition.api.runtime_platform).cpu_architecture == "ARM64"
    error_message = "The images are built for ARM64."
  }
}

run "web_container" {
  command = plan

  assert {
    condition = tomap({
      for item in jsondecode(aws_ecs_task_definition.web.container_definitions)[0].environment :
      item.name => item.value
      }) == tomap({
      API_URL            = "http://api.shop-dev.internal:8080"
      KEEP_ALIVE_TIMEOUT = "125000"
    })
    error_message = "The web app needs the API's private address, and nothing secret."
  }
  assert {
    condition = (
      !can(jsondecode(aws_ecs_task_definition.web.container_definitions)[0].secrets) &&
      aws_ecs_task_definition.web.task_role_arn == null
    )
    error_message = "The web container should get no secrets and no AWS permissions."
  }
  assert {
    condition = (
      jsondecode(aws_ecs_task_definition.web.container_definitions)[0].linuxParameters.initProcessEnabled &&
      jsondecode(aws_ecs_task_definition.web.container_definitions)[0].portMappings[0].containerPort == 3000 &&
      strcontains(join(" ", jsondecode(aws_ecs_task_definition.web.container_definitions)[0].healthCheck.command), ":3000/healthz")
    )
    error_message = "The web container needs an init process, port 3000 and its health check."
  }
  assert {
    condition = (
      aws_service_discovery_private_dns_namespace.main.name == "shop-dev.internal" &&
      aws_service_discovery_service.api.name == "api" &&
      one(aws_service_discovery_service.api.health_check_custom_config).failure_threshold == 1
    )
    error_message = "api.<project>-<environment>.internal should list only API tasks that are healthy."
  }
}

run "deployments" {
  command = plan

  variables {
    api = { cpu = 256, memory = 512, count = 3 }
    web = { cpu = 512, memory = 1024, count = 0 }
  }

  assert {
    condition = (
      aws_ecs_service.api.desired_count == 3 &&
      aws_ecs_service.web.desired_count == 0 &&
      aws_ecs_task_definition.web.cpu == "512" &&
      aws_ecs_task_definition.web.memory == "1024"
    )
    error_message = "CPU, memory and count should come from the variables."
  }
  assert {
    condition = alltrue([
      for service in [aws_ecs_service.api, aws_ecs_service.web] : (
        service.wait_for_steady_state &&
        one(service.deployment_circuit_breaker).enable &&
        one(service.deployment_circuit_breaker).rollback &&
        service.deployment_minimum_healthy_percent == 100 &&
        service.deployment_maximum_percent == 200 &&
        service.force_new_deployment
      )
    ])
    error_message = "A deployment should start the new task before it stops the old one, and roll back when it fails."
  }
  assert {
    condition     = aws_ecs_service.api.health_check_grace_period_seconds >= 120
    error_message = "The first start waits for the database and creates the tables."
  }
}

run "secrets" {
  command = plan

  variables {
    secrets_version = 7
  }

  assert {
    condition = (
      aws_db_instance.main.password_wo_version == 7 &&
      aws_secretsmanager_secret_version.generated.secret_string_wo_version == 7
    )
    error_message = "One number should replace the password in RDS and in Secrets Manager together."
  }
  assert {
    condition     = jsondecode(aws_ecs_task_definition.api.container_definitions)[0].dockerLabels["secrets-version"] == "7"
    error_message = "New secrets should start new tasks: a running one keeps the old values."
  }
  assert {
    condition     = aws_secretsmanager_secret.generated.name == "shop/dev/generated"
    error_message = "The deploy role may only touch secrets under this environment's own path."
  }
  # Otherwise the name stays taken for days, and the environment can't be created again.
  assert {
    condition     = aws_secretsmanager_secret.generated.recovery_window_in_days == 0
    error_message = "A deleted secret should be gone at once."
  }
}

# --- The project's own secrets, from GitHub ------------------------------------------------------

run "no_app_secrets" {
  command = plan

  assert {
    condition     = length(aws_secretsmanager_secret.app) == 0 && length(aws_secretsmanager_secret_version.app) == 0
    error_message = "A secret costs money, so there should be none until the project has something to put in."
  }
}

run "app_secrets" {
  command = plan

  variables {
    app_secrets         = "{\"MAIL_KEY\":\"mail-value\",\"STRIPE_KEY\":\"stripe-value\"}"
    app_secret_names    = ["STRIPE_KEY", "MAIL_KEY"]
    app_secrets_version = 42
  }

  assert {
    condition = (
      aws_secretsmanager_secret.app[0].name == "shop/dev/app" &&
      aws_secretsmanager_secret.app[0].recovery_window_in_days == 0 &&
      aws_secretsmanager_secret_version.app[0].secret_string_wo_version == 42
    )
    error_message = "The secret should be this environment's own, and be written when the version changes."
  }
  assert {
    condition = tomap({
      for secret in jsondecode(aws_ecs_task_definition.api.container_definitions)[0].secrets : secret.name => secret.valueFrom
      if can(regex("_KEY$", secret.name))
      }) == tomap({
      MAIL_KEY   = "arn:aws:secretsmanager:us-east-1:123456789012:secret:shop/dev/app-AbCdEf:MAIL_KEY::"
      STRIPE_KEY = "arn:aws:secretsmanager:us-east-1:123456789012:secret:shop/dev/app-AbCdEf:STRIPE_KEY::"
    })
    error_message = "The API should get each secret under its own name."
  }
  assert {
    condition     = !strcontains(aws_ecs_task_definition.api.container_definitions, "-value")
    error_message = "The task definition is readable for many, so it must not contain a value."
  }
  assert {
    condition     = jsondecode(aws_ecs_task_definition.api.container_definitions)[0].dockerLabels["app-secrets-version"] == "42"
    error_message = "New secrets should start new tasks: a running one keeps the old values."
  }
  assert {
    condition = contains(flatten([
      for statement in jsondecode(aws_iam_role_policy.execution.policy).Statement : statement.Resource
    ]), "arn:aws:secretsmanager:us-east-1:123456789012:secret:shop/dev/app-AbCdEf")
    error_message = "ECS needs to read the secret to start the API."
  }
  assert {
    condition     = !strcontains(aws_ecs_task_definition.web.container_definitions, "_KEY")
    error_message = "The web app should get no secrets."
  }
}

# Without this, an apply that forgets the values would replace the stored ones with nothing.
run "app_secrets_without_values" {
  command = plan

  variables {
    app_secret_names    = ["STRIPE_KEY"]
    app_secrets_version = 42
  }

  expect_failures = [var.app_secrets]
}

run "app_secrets_cannot_replace_the_generated_ones" {
  command = plan

  variables {
    app_secrets      = "{\"TYPEORM_PASSWORD\":\"any\"}"
    app_secret_names = ["TYPEORM_PASSWORD"]
  }

  expect_failures = [var.app_secret_names]
}

# --- What is connected to what -------------------------------------------------------------------

run "connections" {
  command = plan

  assert {
    condition = tomap({
      for name, rule in aws_vpc_security_group_ingress_rule.internal :
      name => "${rule.referenced_security_group_id} to ${rule.security_group_id}:${rule.from_port}-${rule.to_port}"
      }) == tomap({
      load_balancer_to_api = "sg-load-balancer to sg-api:8080-8080"
      load_balancer_to_web = "sg-load-balancer to sg-web:3000-3000"
      web_to_api           = "sg-web to sg-api:8080-8080"
      api_to_database      = "sg-api to sg-database:5432-5432"
    })
    error_message = "Inside the VPC only these four connections are needed. Only the API may reach the database."
  }
  assert {
    condition = tomap({
      for name, rule in aws_vpc_security_group_egress_rule.internal :
      name => "${rule.security_group_id} to ${rule.referenced_security_group_id}:${rule.from_port}-${rule.to_port}"
      }) == tomap({
      load_balancer_to_api = "sg-load-balancer to sg-api:8080-8080"
      load_balancer_to_web = "sg-load-balancer to sg-web:3000-3000"
      web_to_api           = "sg-web to sg-api:8080-8080"
      api_to_database      = "sg-api to sg-database:5432-5432"
    })
    error_message = "Every connection has to be allowed at the sending end as well."
  }
  assert {
    condition = (
      aws_vpc_security_group_ingress_rule.cloudfront.security_group_id == "sg-load-balancer" &&
      toset([for rule in aws_vpc_security_group_egress_rule.https : rule.security_group_id]) == toset(["sg-api", "sg-web"])
    )
    error_message = "CloudFront reaches the load balancer, and only the tasks reach the internet."
  }
  assert {
    condition = (
      aws_lb.main.security_groups == toset(["sg-load-balancer"]) &&
      one(aws_ecs_service.api.network_configuration).security_groups == toset(["sg-api"]) &&
      one(aws_ecs_service.web.network_configuration).security_groups == toset(["sg-web"]) &&
      aws_db_instance.main.vpc_security_group_ids == toset(["sg-database"]) &&
      output.api_security_group == "sg-api"
    )
    error_message = "Everything should have its own security group."
  }
  assert {
    condition = (
      aws_db_subnet_group.main.subnet_ids == toset(["subnet-database-1", "subnet-database-2"]) &&
      aws_db_instance.main.db_subnet_group_name == aws_db_subnet_group.main.name &&
      toset(aws_route_table_association.public[*].subnet_id) == toset(["subnet-public-1", "subnet-public-2"])
    )
    error_message = "The database belongs in the subnets without a route to the internet."
  }
  assert {
    condition = (
      alltrue([for association in aws_route_table_association.public : association.route_table_id == "rtb-public"]) &&
      { for route in aws_route_table.public.route : route.cidr_block => route.gateway_id } == { "0.0.0.0/0" = "igw-main" } &&
      aws_vpc_endpoint.s3.route_table_ids == toset(["rtb-public"])
    )
    error_message = "The public subnets need the route to the internet, for images and for CloudFront."
  }
  assert {
    condition = alltrue([
      for subnets in [
        aws_lb.main.subnets,
        one(aws_ecs_service.api.network_configuration).subnets,
        one(aws_ecs_service.web.network_configuration).subnets,
        toset(output.task_subnets),
      ] : subnets == toset(["subnet-public-1", "subnet-public-2"])
    ])
    error_message = "The load balancer and the tasks need the public subnets."
  }
  assert {
    condition = (
      one(aws_lb_listener_rule.api.action).target_group_arn == "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/api/1" &&
      one(aws_lb_listener_rule.web.action).target_group_arn == "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/web/1"
    )
    error_message = "/api/* should reach the API, and everything else the web app."
  }
  assert {
    condition = alltrue([
      for name, service in { api = aws_ecs_service.api, web = aws_ecs_service.web } : (
        one(service.load_balancer).target_group_arn == "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/${name}/1" &&
        one(service.load_balancer).container_name == name &&
        one(service.load_balancer).container_port == aws_lb_target_group.app[name].port &&
        service.task_definition == "arn:aws:ecs:us-east-1:123456789012:task-definition/${name}:1"
      )
    ])
    error_message = "Each service should run its own task definition behind its own target group."
  }
  assert {
    condition = (
      one(aws_ecs_service.api.service_registries).registry_arn == aws_service_discovery_service.api.arn &&
      length(aws_ecs_service.web.service_registries) == 0
    )
    error_message = "The private name should lead to the API."
  }
}

run "containers_get_their_own_things" {
  command = plan

  assert {
    condition = alltrue([
      for name, task in { api = aws_ecs_task_definition.api, web = aws_ecs_task_definition.web } : (
        jsondecode(task.container_definitions)[0].image == "123456789012.dkr.ecr.us-east-1.amazonaws.com/shop-dev-${name}:abc123" &&
        jsondecode(task.container_definitions)[0].logConfiguration.options.awslogs-group == "/shop/dev/${name}"
      )
    ])
    error_message = "Each task should run its own image and write to its own log."
  }
  assert {
    condition     = { for app, repository in data.aws_ecr_repository.app : app => repository.name } == { api = "shop-dev-api", web = "shop-dev-web" }
    error_message = "Dev should run images from its own repositories."
  }
  assert {
    condition = tomap({
      for secret in jsondecode(aws_ecs_task_definition.api.container_definitions)[0].secrets : secret.name => secret.valueFrom
      }) == tomap({
      TYPEORM_PASSWORD = "arn:aws:secretsmanager:us-east-1:123456789012:secret:shop/dev/generated-AbCdEf:TYPEORM_PASSWORD::"
      PASSPORT_SECRET  = "arn:aws:secretsmanager:us-east-1:123456789012:secret:shop/dev/generated-AbCdEf:PASSPORT_SECRET::"
    })
    error_message = "The database password and the key for the tokens are mixed up or missing."
  }
  # The execution role can read the secrets. Code in the containers must not get it.
  assert {
    condition = (
      aws_ecs_task_definition.api.task_role_arn == "arn:aws:iam::123456789012:role/api" &&
      aws_ecs_task_definition.web.task_role_arn == null &&
      aws_ecs_task_definition.api.execution_role_arn == "arn:aws:iam::123456789012:role/execution" &&
      aws_ecs_task_definition.web.execution_role_arn == "arn:aws:iam::123456789012:role/execution"
    )
    error_message = "ECS starts tasks with the execution role. The API's code uses the API role, and web's none."
  }
  assert {
    condition = (
      aws_iam_role_policy.api_uploads.role == "api" &&
      aws_iam_role_policy.execution.role == "execution"
    )
    error_message = "The permissions are attached to the wrong role."
  }
  assert {
    condition = toset(flatten([
      for statement in jsondecode(aws_iam_role_policy.execution.policy).Statement : statement.Resource
      ])) == toset([
      "*", # signing in to the registry
      "arn:aws:ecr:us-east-1:123456789012:repository/shop-dev-api",
      "arn:aws:ecr:us-east-1:123456789012:repository/shop-dev-web",
      "arn:aws:logs:us-east-1:123456789012:log-group:api:*",
      "arn:aws:logs:us-east-1:123456789012:log-group:web:*",
      "arn:aws:secretsmanager:us-east-1:123456789012:secret:shop/dev/generated-AbCdEf",
    ])
    error_message = "ECS needs both images, both logs and the secret to start the tasks, and nothing else."
  }
}

# --- Network and data ----------------------------------------------------------------------------

run "network" {
  command = plan

  assert {
    condition     = !aws_db_instance.main.publicly_accessible
    error_message = "The database should not be reachable from the internet."
  }
  # A plan can't be asked for resources it doesn't have, so this reads the configuration.
  assert {
    condition = alltrue([
      for file in fileset(path.module, "*.tf") :
      !strcontains(file("${path.module}/${file}"), "resource \"aws_nat_gateway\"")
    ])
    error_message = "A NAT gateway costs more than the two tasks together."
  }
  assert {
    condition = (
      length(aws_subnet.public) == 2 && length(aws_subnet.database) == 2 &&
      length(distinct(aws_subnet.public[*].availability_zone)) == 2 &&
      length(distinct(aws_subnet.database[*].availability_zone)) == 2 &&
      length(distinct(concat(aws_subnet.public[*].cidr_block, aws_subnet.database[*].cidr_block))) == 4
    )
    error_message = "Two public subnets and two for the database, in two zones."
  }
  assert {
    condition = (
      aws_vpc_security_group_ingress_rule.cloudfront.prefix_list_id == "pl-cloudfront" &&
      aws_vpc_security_group_ingress_rule.cloudfront.cidr_ipv4 == null &&
      aws_vpc_security_group_ingress_rule.cloudfront.from_port == 80 &&
      aws_vpc_security_group_ingress_rule.cloudfront.to_port == 80
    )
    error_message = "Only CloudFront should reach the load balancer."
  }
  assert {
    condition     = alltrue([for rule in aws_vpc_security_group_ingress_rule.internal : rule.cidr_ipv4 == null])
    error_message = "Tasks and the database should accept traffic from security groups, not addresses."
  }
}

run "database" {
  command = plan

  assert {
    condition = (
      aws_db_instance.main.engine == "postgres" &&
      aws_db_instance.main.engine_version == "18" &&
      aws_db_instance.main.instance_class == "db.t4g.micro" &&
      aws_db_instance.main.allocated_storage == 20 &&
      aws_db_instance.main.storage_encrypted &&
      !aws_db_instance.main.multi_az
    )
    error_message = "The spec asks for an encrypted single-zone db.t4g.micro with 20 GB."
  }
  assert {
    condition = anytrue([
      for parameter in aws_db_parameter_group.main.parameter :
      parameter.name == "rds.force_ssl" && parameter.value == "1"
    ])
    error_message = "Postgres should refuse connections without TLS."
  }
}

run "uploads" {
  command = plan

  assert {
    condition = (
      aws_s3_bucket_public_access_block.uploads.block_public_acls &&
      aws_s3_bucket_public_access_block.uploads.block_public_policy &&
      aws_s3_bucket_public_access_block.uploads.ignore_public_acls &&
      aws_s3_bucket_public_access_block.uploads.restrict_public_buckets
    )
    error_message = "The uploads bucket should be private."
  }
  assert {
    condition = (
      one(one(aws_s3_bucket_server_side_encryption_configuration.uploads.rule).apply_server_side_encryption_by_default).sse_algorithm == "AES256" &&
      jsondecode(aws_s3_bucket_policy.uploads.policy).Statement[0].Effect == "Deny" &&
      jsondecode(aws_s3_bucket_policy.uploads.policy).Statement[0].Condition.Bool["aws:SecureTransport"] == "false"
    )
    error_message = "The uploads bucket should be encrypted and refuse plain HTTP."
  }
  assert {
    condition     = one(one(aws_s3_bucket_lifecycle_configuration.uploads.rule).abort_incomplete_multipart_upload).days_after_initiation == 1
    error_message = "Parts of interrupted uploads should not be kept and paid for."
  }
}

run "permissions" {
  command = plan

  assert {
    condition = tomap({
      for statement in jsondecode(aws_iam_role_policy.api_uploads.policy).Statement :
      statement.Resource => sort(statement.Action)
      }) == tomap({
      "arn:aws:s3:::uploads"   = ["s3:ListBucket"]
      "arn:aws:s3:::uploads/*" = ["s3:AbortMultipartUpload", "s3:DeleteObject", "s3:GetObject", "s3:PutObject"]
    })
    error_message = "The API may use the objects of its own bucket and nothing else."
  }
  assert {
    condition = alltrue([
      for statement in jsondecode(aws_iam_role_policy.execution.policy).Statement :
      statement.Resource != "*" || statement.Action == "ecr:GetAuthorizationToken"
    ])
    error_message = "Only the registry sign-in, which AWS can't limit, may apply to everything."
  }
  assert {
    condition = alltrue([
      for role in [aws_iam_role.execution, aws_iam_role.api] : (
        role.permissions_boundary == "arn:aws:iam::123456789012:policy/shop-task-boundary-dev" &&
        startswith(role.name, "shop-dev-") &&
        jsondecode(role.assume_role_policy).Statement[0].Principal.Service == "ecs-tasks.amazonaws.com"
      )
    ])
    error_message = "The deploy role may only create roles named <project>-<environment>-* with the boundary."
  }
  # A made-up provider doesn't show the tags it would set, so this reads the configuration.
  assert {
    condition = alltrue([
      for tag, value in { Project = "var.project", Environment = "var.environment" } :
      can(regex("default_tags \\{\\s+tags = \\{[^}]*\\n\\s*${tag}\\s*=\\s*${value}\\n", file("${path.module}/versions.tf")))
    ])
    error_message = "infra/bootstrap keeps dev's deploy role away from production by the tags Project and Environment. Both names have to match."
  }
}

# --- Load balancer and CloudFront ----------------------------------------------------------------

run "load_balancer" {
  command = plan

  assert {
    condition = (
      one(aws_lb_listener.main.default_action).type == "fixed-response" &&
      one(one(aws_lb_listener.main.default_action).fixed_response).status_code == "403"
    )
    error_message = "Requests that don't come through our CloudFront should get a 403."
  }
  assert {
    condition = alltrue([
      for rule in [aws_lb_listener_rule.api, aws_lb_listener_rule.web] :
      anytrue([
        for condition in rule.condition : anytrue([
          for header in condition.http_header :
          header.http_header_name == "X-Origin-Verify" && header.values == toset(["origin-header-value"])
        ])
      ])
    ])
    error_message = "Every rule that forwards should require the secret header."
  }
  assert {
    condition = (
      aws_lb_listener_rule.api.priority < aws_lb_listener_rule.web.priority &&
      toset(flatten([for c in aws_lb_listener_rule.api.condition : [for p in c.path_pattern : p.values]])) == toset(["/api/*"])
    )
    error_message = "/api/* should go to the API before everything else goes to the web app."
  }
  assert {
    condition = (
      one(aws_lb_target_group.app["api"].health_check).path == "/api/v1/status/live" &&
      one(aws_lb_target_group.app["web"].health_check).path == "/healthz" &&
      aws_lb_target_group.app["api"].port == 8080 &&
      aws_lb_target_group.app["web"].port == 3000
    )
    error_message = "Wrong port or health check path."
  }
  assert {
    condition     = aws_lb.main.idle_timeout > one(one(aws_cloudfront_distribution.main.origin).custom_origin_config).origin_read_timeout
    error_message = "The load balancer should not give up before CloudFront does."
  }
  assert {
    condition     = aws_lb.main.idle_timeout < 125
    error_message = "The API closes idle connections after 125 seconds (apps/api/src/app.setup.ts). The load balancer has to be faster, or visitors get a 502 now and then."
  }
}

run "cloudfront" {
  command = plan

  assert {
    condition = alltrue([
      for behavior in concat(aws_cloudfront_distribution.main.default_cache_behavior, aws_cloudfront_distribution.main.ordered_cache_behavior) :
      behavior.viewer_protocol_policy == "redirect-to-https"
    ])
    error_message = "HTTP should redirect to HTTPS."
  }
  assert {
    condition = (
      one(aws_cloudfront_distribution.main.default_cache_behavior).cache_policy_id == local.caching_disabled &&
      { for behavior in aws_cloudfront_distribution.main.ordered_cache_behavior : behavior.path_pattern => behavior.cache_policy_id } == { "/_next/static/*" = local.caching_optimized }
    )
    error_message = "Only /_next/static/* should be cached."
  }
  assert {
    condition     = length(one(aws_cloudfront_distribution.main.default_cache_behavior).allowed_methods) == 7
    error_message = "The API needs every method."
  }
  assert {
    condition = (
      one(one(aws_cloudfront_distribution.main.origin).custom_header).name == "X-Origin-Verify" &&
      one(one(aws_cloudfront_distribution.main.origin).custom_origin_config).origin_protocol_policy == "http-only"
    )
    error_message = "CloudFront should send the secret header, over HTTP until there is a domain."
  }
  assert {
    condition = (
      output.url == "https://d111111abcdef8.cloudfront.net" &&
      length(output.task_subnets) == 2
    )
    error_message = "The outputs should describe this environment."
  }
}

run "custom_domain" {
  command = plan

  variables {
    domain_name                = "app.example.com"
    cloudfront_certificate_arn = "arn:aws:acm:us-east-1:123456789012:certificate/a"
    alb_certificate_arn        = "arn:aws:acm:eu-west-1:123456789012:certificate/b"
  }

  assert {
    condition = (
      aws_cloudfront_distribution.main.aliases == toset(["app.example.com"]) &&
      one(aws_cloudfront_distribution.main.viewer_certificate).acm_certificate_arn == "arn:aws:acm:us-east-1:123456789012:certificate/a" &&
      one(one(aws_cloudfront_distribution.main.origin).custom_origin_config).origin_protocol_policy == "https-only"
    )
    error_message = "CloudFront should answer for the domain and use HTTPS to the load balancer."
  }
  # Without the visitor's Host header, CloudFront checks the certificate against the load
  # balancer's own name and answers 502.
  assert {
    condition = alltrue([
      for behavior in concat(aws_cloudfront_distribution.main.default_cache_behavior, aws_cloudfront_distribution.main.ordered_cache_behavior) :
      behavior.origin_request_policy_id == local.all_viewer
    ])
    error_message = "Cached files need the Host header too, or HTTPS to the load balancer fails."
  }
  assert {
    condition = (
      aws_lb_listener.main.protocol == "HTTPS" &&
      aws_lb_listener.main.port == 443 &&
      aws_lb_listener.main.certificate_arn == "arn:aws:acm:eu-west-1:123456789012:certificate/b" &&
      aws_vpc_security_group_ingress_rule.cloudfront.from_port == 443
    )
    error_message = "The load balancer should listen on HTTPS only."
  }
  assert {
    condition = (
      output.url == "https://app.example.com" &&
      strcontains(aws_ecs_task_definition.api.container_definitions, "https://app.example.com/api/v1/files/download")
    )
    error_message = "Links and CORS should use the domain."
  }
}

# --- Rejected settings ---------------------------------------------------------------------------

run "capacity_table" {
  command = plan

  # Every pair in AWS's table, in GB, so that a mistake in variables.tf shows here:
  # https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-tasks-services.html
  assert {
    condition = {
      for cpu, sizes in local.fargate_memory : cpu => join(" ", [for size in sizes : size / 1024])
      } == {
      256   = "0.5 1 2"
      512   = "1 2 3 4"
      1024  = "2 3 4 5 6 7 8"
      2048  = "4 5 6 7 8 9 10 11 12 13 14 15 16"
      4096  = "8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30"
      8192  = "16 20 24 28 32 36 40 44 48 52 56 60"
      16384 = "32 40 48 56 64 72 80 88 96 104 112 120"
      32768 = "60 120 244"
    }
    error_message = "The accepted CPU and memory pairs differ from the ones Fargate documents."
  }
}

run "accepts_the_largest_pairs" {
  command = plan

  variables {
    api = { cpu = 32768, memory = 249856, count = 1 }
    web = { cpu = 4096, memory = 30720, count = 1 }
  }
}

run "rejects_memory_fargate_does_not_offer" {
  command = plan

  variables {
    api = { cpu = 256, memory = 4096, count = 1 }
    web = { cpu = 8192, memory = 17408, count = 1 }
  }

  expect_failures = [var.api, var.web]
}

run "rejects_cpu_fargate_does_not_offer" {
  command = plan

  variables {
    api = { cpu = 300, memory = 512, count = 1 }
    web = { cpu = 0, memory = 512, count = 1 }
  }

  expect_failures = [var.api, var.web]
}

run "rejects_half_a_task" {
  command = plan

  variables {
    api = { cpu = 256, memory = 512, count = 0.5 }
    web = { cpu = 256, memory = 512, count = -1 }
  }

  expect_failures = [var.api, var.web]
}

run "rejects_auto_sync_in_prod" {
  command = plan

  variables {
    environment = "prod"
    auto_sync   = true
  }

  expect_failures = [var.auto_sync]
}

run "rejects_other_environments" {
  command = plan

  variables {
    environment = "staging"
    auto_sync   = false
  }

  expect_failures = [var.environment]
}

run "rejects_a_domain_without_certificates" {
  command = plan

  variables {
    domain_name = "app.example.com"
  }

  expect_failures = [var.domain_name]
}

run "rejects_certificates_without_a_domain" {
  command = plan

  variables {
    cloudfront_certificate_arn = "arn:aws:acm:us-east-1:123456789012:certificate/a"
    alb_certificate_arn        = "arn:aws:acm:us-east-1:123456789012:certificate/b"
  }

  expect_failures = [var.domain_name]
}

run "rejects_a_cloudfront_certificate_from_another_region" {
  command = plan

  variables {
    domain_name                = "app.example.com"
    cloudfront_certificate_arn = "arn:aws:acm:eu-west-1:123456789012:certificate/a"
    alb_certificate_arn        = "arn:aws:acm:eu-west-1:123456789012:certificate/b"
  }

  expect_failures = [var.cloudfront_certificate_arn]
}

# --- Project names -------------------------------------------------------------------------------

run "longest_project_name" {
  command = plan

  variables {
    project             = "a-project-with-23-chars"
    environment         = "prod"
    auto_sync           = false
    deletion_protection = true
  }

  assert {
    condition = (
      length(var.project) == 23 &&
      length(aws_lb.main.name) <= 32 &&
      alltrue([for group in aws_lb_target_group.app : length(group.name) <= 32]) &&
      alltrue([for role in [aws_iam_role.api, aws_iam_role.execution] : length(role.name) <= 64]) &&
      length(aws_s3_bucket.uploads.bucket) <= 63 &&
      length(aws_db_instance.main.identifier) <= 63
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

run "rejects_a_project_name_with_capitals" {
  command = plan

  variables {
    project = "Shop"
  }

  expect_failures = [var.project]
}

run "rejects_a_project_name_with_a_double_hyphen" {
  command = plan

  variables {
    project = "my--shop"
  }

  expect_failures = [var.project]
}

run "rejects_a_project_name_aws_reserves" {
  command = plan

  variables {
    project = "aws-shop"
  }

  expect_failures = [var.project]
}
