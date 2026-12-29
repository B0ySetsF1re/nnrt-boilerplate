#!/usr/bin/env bash
# image-exists.sh REPOSITORY TAG: prints exists=true or exists=false, for $GITHUB_OUTPUT. Any other
# answer from AWS is an error, or a missing permission would look like a missing image.
set -euo pipefail

if answer=$(aws ecr describe-images --repository-name "$1" --image-ids "imageTag=$2" 2>&1); then
  echo "$1:$2 exists already, so it is not built again." >&2
  echo 'exists=true'
elif [[ $answer == *ImageNotFoundException* ]]; then
  echo "$1:$2 doesn't exist yet." >&2
  echo 'exists=false'
else
  echo "$answer" >&2
  if [[ $answer == *RepositoryNotFoundException* ]]; then
    echo "::error::There is no image repository $1. Apply infra/bootstrap first, and check PROJECT_NAME and AWS_REGION." >&2
  fi
  exit 1
fi
