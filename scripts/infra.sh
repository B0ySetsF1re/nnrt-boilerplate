#!/usr/bin/env bash
# infra.sh deploy|destroy dev|prod: what the workflows cd and destroy run, once signed in to AWS.
# Needs TF_STATE_BUCKET, TF_VAR_project and TF_VAR_region. deploy also needs TF_VAR_image_tag
# and what app-secrets.sh sets, and prints url=... and paused=true|false to $GITHUB_OUTPUT.
set -euo pipefail

action=$1
environment=$2
: "${TF_STATE_BUCKET:?}" "${TF_VAR_project:?}" "${TF_VAR_region:?}"
[[ $environment == dev || $environment == prod ]] || {
  echo "::error::The environment must be dev or prod, not $environment."
  exit 1
}

cd "$(dirname "$0")/../infra"
settings="envs/$environment.tfvars"
plan="$environment.tfplan"
changing=false
cancelled=false
child=
export TF_IN_AUTOMATION=true TF_INPUT=false

# When a run is cancelled, GitHub sends Ctrl+C to this script only, and kills everything 10 seconds
# later. So the signal is passed on, and Terraform stops waiting, saves the state and unlocks it. Only
# once: at a second one it would quit without saving.
pass_on() {
  if [[ $cancelled == true && -n $child ]]; then
    kill -INT "$child" 2>/dev/null || true
    child=
  fi
}
trap 'cancelled=true; pass_on' INT TERM

# Runs Terraform, and nothing more once the run is cancelled, whichever command was running then.
interruptible() {
  [[ $cancelled == false ]] || exit 130
  local status=0 pid
  terraform "$@" &
  pid=$!
  child=$pid
  pass_on
  wait "$pid" || status=$?
  # A signal ends the wait, not Terraform.
  while kill -0 "$pid" 2>/dev/null; do
    status=0
    wait "$pid" || status=$?
  done
  child=
  [[ $cancelled == false ]] || exit 130
  return "$status"
}

# Always, and right before the rest: .terraform remembers the environment of the last init, and a
# destroy would take that one, whatever the settings say.
init() {
  interruptible init -reconfigure -lockfile=readonly \
    -backend-config="bucket=$TF_STATE_BUCKET" \
    -backend-config="key=$environment/terraform.tfstate" \
    -backend-config="region=$TF_VAR_region"
}

apply() {
  [[ $cancelled == false ]] || exit 130
  changing=true
  interruptible apply "$plan"
}

explain_state() {
  cat <<EOF

If it says "Error acquiring the state lock": an earlier run was killed and left its lock. Make sure
that nobody is running Terraform for $environment, then remove it and start this workflow again:
  aws s3 rm s3://$TF_STATE_BUCKET/$environment/terraform.tfstate.tflock
EOF
  if [[ -f errored.tfstate ]]; then
    cat <<EOF

Terraform couldn't save its state, so what this run created or deleted isn't recorded. If the next
run says that something already exists, delete that in AWS or import it (terraform import).
EOF
  fi
}

explain() {
  if [[ $changing == false && $cancelled == true ]]; then
    echo "::error::The $action of $environment was cancelled before it changed anything."
    explain_state
  elif [[ $changing == false ]]; then
    echo "::error::The $action of $environment stopped before it changed anything. Fix the cause above, then start the workflow again."
    explain_state
  else
    echo "::error::The $action of $environment failed halfway. What to do is at the end of this step's log."
    "explain_$action"
    explain_state
  fi
}

explain_deploy() {
  cat <<EOF

What was finished stays, and the next deployment goes on from there: fix the cause, then start CD
again. If the new containers didn't start, ECS went back to the old ones; their logs are in
CloudWatch, in the log groups /$TF_VAR_project/$environment/api and web.

If this was the first deployment, or one with a new secrets_version: add 1 to secrets_version in
infra/$settings before the next one. Otherwise the database and the API could have different
passwords (see infra/secrets.tf).
EOF
}

explain_destroy() {
  cat <<EOF

What was deleted is gone, and the site is probably down. What is left still costs money. Fix the
cause and start this workflow again; it goes on with the rest.

If it says "BucketNotEmpty": AWS doesn't delete uploaded files of production by itself. Copy what
you want to keep, then empty the bucket named in the message:
  aws s3 rm s3://<bucket> --recursive

To keep $environment after all: add 1 to secrets_version in infra/$settings and run CD.
EOF
}

deploy() {
  : "${TF_VAR_image_tag:?}"
  init
  interruptible plan -var-file="$settings" -out="$plan"
  # A count of 0 in the settings pauses the app, so the site can't answer.
  local paused url
  paused=$(terraform show -json "$plan" |
    jq -r '[.variables.api.value.count, .variables.web.value.count] | map(tonumber) | min == 0')
  apply
  url=$(terraform output -raw url)
  {
    echo "url=$url"
    echo "paused=$paused"
  } >>"${GITHUB_OUTPUT:-/dev/stdout}"
  echo "Deployed: $url"
}

refuse() {
  echo "::error::$environment is protected, so nothing was changed. $1"
  cat <<EOF

To destroy $environment:
1. Set deletion_protection = false in infra/$settings and commit it.
2. Run CD for $environment, which turns the protection off in AWS.
3. Production only: empty the bucket of uploaded files, after copying what you want to keep.
4. Run this workflow again.
EOF
  trap - EXIT
  exit 1
}

destroy() {
  # Without the protection off in the settings there is no need to ask AWS. Anything but a plain
  # "false" counts as protected.
  grep -Eq '^deletion_protection[[:space:]]*=[[:space:]]*false[[:space:]]*(#.*)?$' "$settings" ||
    refuse "infra/$settings doesn't say deletion_protection = false."

  # Terraform wants values, but uses none of the images and deletes all secrets.
  export TF_VAR_image_tag=none TF_VAR_app_secret_names='[]'
  init
  interruptible plan -destroy -var-file="$settings" -out="$plan"

  # What AWS has. If the new setting wasn't deployed yet, AWS would refuse to delete the database,
  # but only after the containers and CloudFront are gone.
  local protected
  protected=$(terraform show -json "$plan" | jq -r '
    [.prior_state.values.root_module.resources[]?
      | select(.values.deletion_protection == true or .values.enable_deletion_protection == true)
      | .address] | join(", ")')
  [[ -z $protected ]] || refuse "AWS still protects $protected: the new setting isn't deployed yet."

  apply
  cat <<EOF

$environment is destroyed. These stay, on purpose:
- its images, and Terraform's state bucket (infra/bootstrap)
- for production, a last snapshot of the database, which costs a little every month. An administrator
  can restore or delete it in RDS under Snapshots: $TF_VAR_project-prod-final-...
EOF
}

case $action in
  deploy | destroy) ;;
  *)
    echo "Usage: $0 deploy|destroy dev|prod" >&2
    exit 1
    ;;
esac
trap 'status=$?; [[ $status -eq 0 ]] || explain; exit "$status"' EXIT
"$action"
