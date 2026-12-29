# The load balancer has to be public for CloudFront to reach it. Its security group accepts only
# CloudFront's addresses.
#trivy:ignore:AWS-0053
resource "aws_lb" "main" {
  name            = local.name
  subnets         = aws_subnet.public[*].id
  security_groups = [aws_security_group.load_balancer.id]

  # How long a connection may be silent. An upload can take longer than this in total, as long as
  # bytes keep arriving. Longer than CloudFront's origin_read_timeout, so CloudFront gives up first.
  # Both servers must keep idle connections open for longer than this. The web server follows this
  # number (KEEP_ALIVE_TIMEOUT in ecs.tf). The API has a fixed one, in apps/api/src/app.setup.ts.
  idle_timeout = 120

  drop_invalid_header_fields = true
  enable_deletion_protection = var.deletion_protection

  # AWS refuses to create a public load balancer in subnets without a route to the internet.
  depends_on = [aws_route_table_association.public]
}

locals {
  target_groups = {
    api = { port = 8080, health_check = "/api/v1/status/live" }
    web = { port = 3000, health_check = "/healthz" }
  }
}

resource "aws_lb_target_group" "app" {
  for_each = local.target_groups

  name        = "${local.name}-${each.key}"
  vpc_id      = aws_vpc.main.id
  target_type = "ip"
  protocol    = "HTTP"
  port        = each.value.port

  # During a deployment, how long requests that already reached the old task may take to finish.
  # Slow uploads are the reason for two minutes.
  deregistration_delay = 120

  health_check {
    path                = each.value.health_check
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

# HTTP until there is a domain, since nobody can get a certificate for AWS's own names. Then HTTPS.
# There is never both: see the note about the 60 rules in security.tf.
#trivy:ignore:AWS-0054
resource "aws_lb_listener" "main" {
  load_balancer_arn = aws_lb.main.arn
  port              = local.custom_domain ? 443 : 80
  protocol          = local.custom_domain ? "HTTPS" : "HTTP"
  certificate_arn   = var.alb_certificate_arn
  ssl_policy        = local.custom_domain ? "ELBSecurityPolicy-TLS13-1-2-2021-06" : null

  # Whatever doesn't match a rule below didn't come through our CloudFront.
  default_action {
    type = "fixed-response"

    fixed_response {
      content_type = "text/plain"
      message_body = "Forbidden"
      status_code  = "403"
    }
  }
}

resource "aws_lb_listener_rule" "api" {
  listener_arn = aws_lb_listener.main.arn
  priority     = 10

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app["api"].arn
  }

  condition {
    path_pattern {
      values = ["/api/*"]
    }
  }

  condition {
    http_header {
      http_header_name = "X-Origin-Verify"
      values           = [random_password.origin_verify.result]
    }
  }
}

resource "aws_lb_listener_rule" "web" {
  listener_arn = aws_lb_listener.main.arn
  priority     = 20

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app["web"].arn
  }

  condition {
    http_header {
      http_header_name = "X-Origin-Verify"
      values           = [random_password.origin_verify.result]
    }
  }
}
