#!/usr/bin/env bash
# Removes the zone route and the Worker of one PR preview (hse-preview-pr-<N>).
# Reads both Cloudflare lists before deleting anything: an API failure or an
# unexpected answer fails the step, and a preview that is already gone is a notice.
set -euo pipefail
: "${CLOUDFLARE_API_TOKEN:?}" "${CLOUDFLARE_ACCOUNT_ID:?}" "${PR:?}"
api="${CLOUDFLARE_API:-https://api.cloudflare.com/client/v4}"
worker="hse-preview-pr-$PR"

cf() {
  curl --fail-with-body --silent --show-error -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$@"
}

# A successful Cloudflare answer with a list in `result`; anything else stops the step.
list() {
  local answer
  if ! answer=$(cf "$1"); then
    echo "::error::Cloudflare API request failed: $2" >&2
    return 1
  fi
  if ! jq -e '.success == true and (.result | type == "array")' <<< "$answer" > /dev/null 2>&1; then
    echo "::error::Unexpected Cloudflare API answer: $2" >&2
    return 1
  fi
  printf '%s' "$answer"
}

zones=$(list "$api/zones?name=nalinor.dev" "zone lookup")
zone=$(jq -er '.result[0].id' <<< "$zones") || {
  echo "::error::Zone nalinor.dev not found" >&2
  exit 1
}
routes=$(list "$api/zones/$zone/workers/routes" "worker routes")
scripts=$(list "$api/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/scripts" "worker scripts")

mapfile -t ids < <(jq -r --arg w "$worker" '.result[] | select(.script == $w) | .id' <<< "$routes")
for id in "${ids[@]}"; do
  cf -X DELETE "$api/zones/$zone/workers/routes/$id" > /dev/null
  echo "removed the route of $worker"
done
if [[ ${#ids[@]} -eq 0 ]]; then
  echo "::notice::$worker has no route"
fi

if jq -e --arg w "$worker" 'any(.result[]; .id == $w)' <<< "$scripts" > /dev/null; then
  cf -X DELETE "$api/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/scripts/$worker?force=true" > /dev/null
  echo "removed $worker"
else
  echo "::notice::$worker is already removed"
fi
