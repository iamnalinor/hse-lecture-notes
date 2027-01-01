#!/usr/bin/env bash
# Opens or updates the pull request of the scheduled HSE documents sync: publish-legal-sync.sh <report.md> <failed.txt>
# failed.txt lists the documents that failed: the others are published, but the absence of changes proves nothing.
# The branch is rewritten on every run, so a commit that anyone but the sync made, as author or committer, stops the script.
set -euo pipefail
report="$1"
failed="$2"
branch=bot/sync_legal
bot_email="41898282+github-actions[bot]@users.noreply.github.com"

pr=$(gh pr list --base main --head "$branch" --state open --json number --jq '.[0].number // empty')
ref="refs/heads/$branch"
previous=$(git ls-remote origin "$ref" | cut -f1)
if [[ -n "$previous" ]]; then
  authors=$(gh api --paginate "repos/$GITHUB_REPOSITORY/compare/main...$previous" \
    --jq '.commits[] | "\(.sha[:8]) \(.commit.author.email) \(.commit.committer.email)"')
  # A cherry-pick or an amend keeps the author and records the one who did it as the committer.
  foreign=$(awk -v bot="$bot_email" 'NF && ($2 != bot || $3 != bot) {print $1}' <<< "$authors")
  if [[ -n "$foreign" ]]; then
    echo "::error::$branch has commits that the sync did not make: $(cut -d' ' -f1 <<< "$foreign" | paste -sd' ')." \
      "Merge the pull request or move the commits to another branch, then delete $branch and rerun the sync."
    exit 1
  fi
fi

# Whether `git diff` with these arguments finds a difference. Any code but 1 is a failure of git, not a difference.
has_diff() {
  local status=0
  git diff --quiet "$@" || status=$?
  if ((status > 1)); then exit 1; fi
  ((status == 1))
}

# Whether the branch has another version of a document, its images or its lock entry than the revision.
# The hash of the converter alone does not make another version: `sync_legal.py` ignores it too.
differs_from() {
  local revision="$1" slug="$2" ours theirs
  local entry='.documents[$slug] | del(.generator_sha256)'
  if has_diff "$revision" "$previous" -- "content/legal/$slug.md" "content/legal/assets/$slug"; then return 0; fi
  ours=$(git show "$revision:content/legal/lock.json" | jq -S --arg slug "$slug" "$entry") || exit 1
  theirs=$(git show "$previous:content/legal/lock.json" | jq -S --arg slug "$slug" "$entry") || exit 1
  [[ "$ours" != "$theirs" ]]
}

# A failed document has the version from main here. Rewriting the branch would drop its newer version that waits
# in the open pull request. A branch without one is a leftover: its changes are merged or rejected.
if [[ -s "$failed" && -n "$pr" && -n "$previous" ]]; then
  git fetch -q --depth=2 origin "$previous"
  while IFS= read -r slug; do
    # The branch is one commit on top of the main it was made from.
    if differs_from "$previous^" "$slug" && differs_from HEAD "$slug"; then
      echo "::warning::$branch keeps the update of $slug that this partial sync could not repeat. Merge the pull request or rerun the sync."
      exit 0
    fi
  done < "$failed"
fi

source_revision=$(git rev-parse HEAD)
require_current_main() {
  local main
  main=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
  if [[ "$main" != "$source_revision" ]]; then
    echo "::error::main changed during the sync. Rerun it with the latest sources."
    exit 1
  fi
}

git add -- content/legal
if ! has_diff --cached; then
  if [[ -n "$pr" && ! -s "$failed" ]]; then
    require_current_main
    gh pr close "$pr" --comment "Последняя синхронизация не нашла отличий от main."
  fi
  exit 0
fi

git config user.name "github-actions[bot]"
git config user.email "$bot_email"
git commit -q -m "Update HSE legal documents"
require_current_main
git push -q --force-with-lease="$ref:$previous" origin "HEAD:$ref"

if [[ -z "$pr" ]]; then
  url=$(gh pr create --base main --head "$branch" --title "Update HSE legal documents" \
    --body "Ветку \`$branch\` ведет бот. Чтобы дополнить изменения, создай от нее другую ветку: чужие коммиты в этой ветке остановят синхронизацию.")
  pr="${url##*/}"
fi
python3 pipeline/update_pr_description.py "$pr" --report "$report"
