# Two public subnets for the load balancer and the tasks, two without internet for the database.
# There is no NAT gateway: it costs more per month than both tasks. The tasks have public addresses
# instead, to fetch images and reach AWS, and security.tf decides who may connect to them.

data "aws_availability_zones" "available" {
  state = "available"
  # Fargate has no ARM64 in this one zone of us-east-1.
  exclude_zone_ids = ["use1-az3"]

  # Leaves out Local Zones, which lack most of the services used here.
  filter {
    name   = "opt-in-status"
    values = ["opt-in-not-required"]
  }
}

resource "aws_vpc" "main" {
  cidr_block = "10.0.0.0/16"
  # Both are needed for the private name of the API.
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = { Name = local.name }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id

  tags = { Name = local.name }
}

resource "aws_subnet" "public" {
  count = 2

  vpc_id            = aws_vpc.main.id
  availability_zone = data.aws_availability_zones.available.names[count.index]
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index)

  tags = { Name = "${local.name}-public-${count.index + 1}" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }

  tags = { Name = "${local.name}-public" }
}

resource "aws_route_table_association" "public" {
  count = 2

  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

# These keep the VPC's own route table, which has no way out. RDS insists on two zones, even for a
# database that runs in one.
resource "aws_subnet" "database" {
  count = 2

  vpc_id            = aws_vpc.main.id
  availability_zone = data.aws_availability_zones.available.names[count.index]
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index + 10)

  tags = { Name = "${local.name}-database-${count.index + 1}" }
}

# Free, and keeps uploads and downloads inside the AWS network.
resource "aws_vpc_endpoint" "s3" {
  vpc_id          = aws_vpc.main.id
  service_name    = "com.amazonaws.${var.region}.s3"
  route_table_ids = [aws_route_table.public.id]

  tags = { Name = "${local.name}-s3" }
}

# --- Private name of the API: api.<project>-<environment>.internal ---

resource "aws_service_discovery_private_dns_namespace" "main" {
  name = "${local.name}.internal"
  vpc  = aws_vpc.main.id
}

resource "aws_service_discovery_service" "api" {
  name = "api"

  # ECS removes the last task from here shortly after its service is deleted. Without this,
  # destroying the environment fails if Terraform is faster.
  force_destroy = true

  dns_config {
    namespace_id = aws_service_discovery_private_dns_namespace.main.id

    dns_records {
      type = "A"
      # Short, so the web app soon stops calling a task that is being replaced.
      ttl = 10
    }
  }

  # ECS reports the result of the container's health check here, so a new task gets a name only once
  # it answers. The provider calls these settings deprecated in favour of health_check_config, but
  # that one is for public names only, and it silently ignores the block when it is empty.
  health_check_custom_config {
    failure_threshold = 1 # the only value AWS has
  }
}
