#!/usr/bin/env bash
# Opens or updates the pull request of the scheduled HSE documents sync: publish-legal-sync.sh <report.md> [complete|partial]
# `partial` means that some documents failed: the others are published, but the absence of changes proves nothing.
# The branch is rewritten on every run, so a commit that anyone but the sync made, as author or committer, stops the script.
set -euo pipefail
report="$1"
result="${2:-complete}"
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

# A failed document has the version from main here. Rewriting the branch would drop its newer version that waits there.
if [[ "$result" == partial && -n "$previous" ]]; then
  pending=$(gh api "repos/$GITHUB_REPOSITORY/compare/main...$previous" \
    --jq '.files[]?.filename | select(test("^content/legal/[^/]+\\.md$"))')
  while IFS= read -r path; do
    if [[ -n "$path" && -z "$(git status --porcelain -- "$path")" ]]; then
      echo "::warning::$branch keeps the update of $path that this partial sync could not repeat. Merge the pull request or rerun the sync."
      exit 0
    fi
  done <<< "$pending"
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
if git diff --cached --quiet; then
  if [[ -n "$pr" && "$result" == complete ]]; then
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
