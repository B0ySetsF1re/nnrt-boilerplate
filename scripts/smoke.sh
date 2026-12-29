#!/bin/sh
# Builds both images, starts them with Postgres under the compose project nnrtbp-smoke, checks that
# they work together, and removes the containers, network and volumes again. The last line is
# "smoke: ok". Needs curl and docker with compose.
#
# The host ports differ from those of `npm run dev`; change them with SMOKE_WEB_PORT,
# SMOKE_API_PORT and SMOKE_POSTGRES_PORT.
set -eu

export WEB_PORT="${SMOKE_WEB_PORT:-13000}"
export API_PORT="${SMOKE_API_PORT:-18080}"
export POSTGRES_PORT="${SMOKE_POSTGRES_PORT:-15432}"
web="http://127.0.0.1:$WEB_PORT"
api="http://127.0.0.1:$API_PORT/api/v1"
root=$(cd "$(dirname "$0")/.." && pwd)
child=
passed=

# Only to be run through `within`: the exec makes the subshell that `within` starts into docker
# itself, so stopping it stops docker. Called directly, it would end this script.
compose() {
  exec docker compose --project-directory "$root" -f "$root/docker-compose.yaml" \
    -p nnrtbp-smoke --profile app "$@"
}

# Ends the command that `within` started: asks it to stop, and kills it if it is still there 10 s
# later. The docker CLI runs compose as a process of its own, which has to be killed with it.
stop_child() {
  kill "$child" 2>/dev/null || true
  grace=10
  while kill -0 "$child" 2>/dev/null && [ "$grace" -gt 0 ]; do
    sleep 1
    grace=$((grace - 1))
  done
  if kill -0 "$child" 2>/dev/null; then
    pkill -KILL -P "$child" 2>/dev/null || true
    kill -9 "$child" 2>/dev/null || true
  fi
  wait "$child" 2>/dev/null || true
  child=
}

# within SECONDS COMMAND...: runs the command and stops it if it takes longer. macOS has no
# `timeout`.
within() {
  left=$1
  shift
  "$@" &
  child=$!
  while kill -0 "$child" 2>/dev/null; do
    if [ "$left" -le 0 ]; then
      echo "smoke: timed out: $*" >&2
      stop_child
      return 124
    fi
    sleep 1
    left=$((left - 1))
  done
  code=0
  wait "$child" || code=$?
  child=
  return "$code"
}

cleanup() {
  # Not a name that within uses: shell variables are global.
  status=$?
  trap - EXIT
  # A second Ctrl+C must not leave containers behind.
  trap '' INT TERM HUP
  set +e
  [ -z "$child" ] || stop_child
  # The shell can end early with 0, as macOS's bash does on an unset variable.
  if [ "$status" -eq 0 ] && [ -z "$passed" ]; then
    status=1
  fi
  # 129 and above: interrupted, so there is no failure to explain.
  if [ "$status" -ne 0 ] && [ "$status" -lt 129 ]; then
    echo 'smoke: the logs of the containers:' >&2
    within 30 compose logs --no-color --tail=200 >&2
  fi
  # Compose takes Ctrl+C back although it is ignored here, so another one cancels the removal. Then
  # it is tried again.
  tries=5
  until within 120 compose down --volumes --remove-orphans --timeout 20; do
    tries=$((tries - 1))
    if [ "$tries" -le 0 ]; then
      echo 'smoke: could not remove the nnrtbp-smoke project' >&2
      [ "$status" -ne 0 ] || status=1
      break
    fi
  done
  if [ "$status" -eq 0 ]; then
    echo 'smoke: ok'
  else
    echo "smoke: failed" >&2
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

fail() {
  echo "smoke: $*" >&2
  exit 1
}

# What the page says about the API, or nothing if there is no page.
page_status() {
  curl -fsS --max-time 10 "$web/" 2>/dev/null |
    sed -n 's/.*data-testid="api-status">\([^<]*\)<.*/\1/p'
}

expect_page() {
  tries=15
  while :; do
    got=$(page_status) || got=
    [ "$got" != "$1" ] || break
    tries=$((tries - 1))
    [ "$tries" -gt 0 ] || fail "the page should show '$1' but shows '$got'"
    sleep 1
  done
  echo "smoke: the page shows $1"
}

# expect_post STATUS PATH JSON
expect_post() {
  got=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' \
    -H 'content-type: application/json' -d "$3" "$api$2") || got='no answer'
  [ "$got" = "$1" ] || fail "POST $2 should answer $1, not $got"
  echo "smoke: POST $2 answers $1"
}

# Nothing from an earlier run that was killed, so that the database starts empty.
within 120 compose down --volumes --remove-orphans --timeout 20
# The first build downloads the base images and every package.
within 1200 compose build
within 240 compose up -d --wait --wait-timeout 180

expect_page ok
expect_post 201 /auth/signup \
  '{"role":"USER","firstName":"Smoke","lastName":"Test","email":"smoke@e.mail","password":"password1"}'
# Signing in works, so the refusal below is about the account.
expect_post 201 /auth/signin '{"email":"smoke@e.mail","password":"password1"}'
# The sample admin is for local development. It must not exist here.
expect_post 401 /auth/signin '{"email":"example@e.mail","password":"password"}'

within 60 compose stop --timeout 20 api
expect_page unavailable
passed=yes
