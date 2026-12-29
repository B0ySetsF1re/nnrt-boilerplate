#!/usr/bin/env bash
# wait-for-site.sh URL: waits until the page and the API answer 200, at most about 10 minutes.
# Terraform has waited for the containers by now; the first time, CloudFront's address needs longer.
set -euo pipefail

url=$1
deadline=$((SECONDS + ${WAIT_SECONDS:-600}))

status() {
  curl -s -o /dev/null --max-time 10 -w '%{http_code}' "$url$1" || true
}

while :; do
  page=$(status /)
  api=$(status /api/v1/status/live)
  if [[ $page == 200 && $api == 200 ]]; then
    echo "$url answers."
    exit 0
  fi
  if ((SECONDS >= deadline)); then
    break
  fi
  echo "Not yet: the page answers $page, the API $api (000: no answer)."
  sleep "${WAIT_PAUSE:-10}"
done

echo "::error::$url doesn't answer as it should: the page $page, the API $api (000: no answer)."
echo "The deployment itself is finished and stays. The logs of the containers are in CloudWatch, in"
echo "the log groups /<project>/<environment>/api and web. With a new custom domain, its DNS record"
echo "has to point to the Terraform output cloudfront_domain first."
exit 1
