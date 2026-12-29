#!/usr/bin/env bash
# check-variables.sh NAME...: fails if one of these GitHub variables, passed on as environment
# variables, has no value. Otherwise the first sign would be an error from AWS or Terraform.
set -euo pipefail

missing=0
for name in "$@"; do
  if [[ -z "${!name:-}" ]]; then
    where='of the repository'
    [[ $name != AWS_DEPLOY_ROLE_ARN ]] || where='of the GitHub environment (dev and prod each have their own)'
    echo "::error::The variable $name $where is not set. See Settings, Secrets and variables, Actions."
    missing=1
  fi
done
exit "$missing"
