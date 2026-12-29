output "state_bucket" {
  description = "For the GitHub variable TF_STATE_BUCKET."
  value       = aws_s3_bucket.state.id
}

output "deploy_role_arns" {
  description = "For the variable AWS_DEPLOY_ROLE_ARN of the GitHub environments dev and prod, each its own."
  value       = { for environment, role in aws_iam_role.deploy : environment => role.arn }
}
