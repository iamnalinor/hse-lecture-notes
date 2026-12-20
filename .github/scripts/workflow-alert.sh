#!/usr/bin/env bash
# The workflows serialize their runs. Open one incident until recovery, without
# comments on every retry. Only manage issues opened by our Actions bot.
set -euo pipefail
title="$1 failed"
result=$2
issues=$(gh api --paginate "repos/$GITHUB_REPOSITORY/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100" \
  --jq '.[] | select(.pull_request == null) | [.number, .title] | @tsv')
number=$(awk -F '\t' -v title="$title" '$2 == title { print $1; exit }' <<< "$issues")
if [[ "$result" == failure && -z "$number" ]]; then
  gh issue create --title "$title" --body "Review the [first failed run]($GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID). Further failures are grouped here until the workflow succeeds."
elif [[ "$result" == success && -n "$number" ]]; then
  gh issue close "$number"
fi
