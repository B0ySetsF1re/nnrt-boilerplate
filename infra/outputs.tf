output "url" {
  description = "Address of the site. The API is under /api/v1."
  value       = local.url
}

output "cloudfront_domain" {
  description = "Where the DNS record of a custom domain has to point."
  value       = aws_cloudfront_distribution.main.domain_name
}

# The rest is what `aws ecs run-task` needs to run a command in the API's image, such as making the
# first admin.

output "cluster_name" {
  value = aws_ecs_cluster.main.name
}

output "api_task_definition" {
  value = aws_ecs_task_definition.api.arn
}

output "task_subnets" {
  value = aws_subnet.public[*].id
}

output "api_security_group" {
  value = aws_security_group.api.id
}
