# shellcheck shell=bash
# Sourced by the workflow cd, right before Terraform. Checks the project's own secrets, which are in the
# environment, and passes them on to Terraform: see docs/secrets.md. Needs a built API. Stops the
# shell when a secret is missing or wrong.

if ! app_secrets=$(node "$(dirname "${BASH_SOURCE[0]}")/../apps/api/dist/cli/app-secrets.js"); then
  echo "::error::A secret is missing or wrong, so nothing was changed. The line above says which. Set it in GitHub: Settings, Environments, Environment secrets."
  exit 1
fi
TF_VAR_app_secrets=$(jq -c .values <<<"$app_secrets")
TF_VAR_app_secret_names=$(jq -c .names <<<"$app_secrets")
TF_VAR_app_secrets_version=$(jq .version <<<"$app_secrets")
export TF_VAR_app_secrets TF_VAR_app_secret_names TF_VAR_app_secrets_version
unset app_secrets
