#!/usr/bin/env bash
# push-release.sh TAG: pushes the release commit and its tag to master, both or neither, and prints
# sha=..., the commit that was pushed, for $GITHUB_OUTPUT. Signs in with the deploy key in
# RELEASE_DEPLOY_KEY if there is one, otherwise with the job's own token in GH_TOKEN.
set -euo pipefail

tag=$1

if [[ -n ${RELEASE_DEPLOY_KEY:-} ]]; then
  # Private to this script, and gone when it ends.
  folder=$(mktemp -d)
  trap 'rm -rf "$folder"' EXIT
  (umask 077 && printf '%s\n' "$RELEASE_DEPLOY_KEY" >"$folder/key")
  # GitHub's own keys, over https, so that SSH knows who it is talking to.
  gh api meta --jq '.ssh_keys[] | "github.com " + .' >"$folder/known_hosts"
  export GIT_SSH_COMMAND="ssh -i '$folder/key' -o IdentitiesOnly=yes -o IdentityAgent=none -o StrictHostKeyChecking=yes -o UserKnownHostsFile='$folder/known_hosts'"
  sign_in=()
  remote="git@github.com:$GITHUB_REPOSITORY.git"
else
  sign_in=(-c credential.helper= -c 'credential.helper=!gh auth git-credential')
  remote="https://github.com/$GITHUB_REPOSITORY.git"
fi

# ${...+...}: macOS's old bash takes an empty list for an unset variable.
if ! git ${sign_in[@]+"${sign_in[@]}"} push --atomic "$remote" HEAD:refs/heads/master "refs/tags/$tag" >&2; then
  cat >&2 <<EOF
::error title=Nothing was released::The push of $tag failed. See the end of this step's log.
If it says "fetch first" or "non-fast-forward": master has new commits. Start a new CD run.
"Re-run jobs" takes the old commit again and does not help.
If it says "protected branch" or "rule violations": this job may not push to master. Create an SSH
key, add its public half as a deploy key with write access, add "Deploy keys" to the bypass list of
the ruleset for master, and save its private half as the secret RELEASE_DEPLOY_KEY of the
environment prod. Or set the variable SKIP_RELEASE to true to deploy without releases.
EOF
  exit 1
fi
echo "sha=$(git rev-parse HEAD)"
