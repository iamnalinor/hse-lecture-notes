#!/usr/bin/env bash
set -euo pipefail
branch=bot/sync_vendor
ref=refs/heads/$branch
bot='github-actions[bot]'
email='41898282+github-actions[bot]@users.noreply.github.com'
manual_review() {
  echo "::error::Manual review required for $branch. $1" >&2
  exit 1
}

pr=$(gh pr list --base main --head "$branch" --state open --json number --jq '.[0].number // empty')
previous=$(git ls-remote origin "$ref" | cut -f1)
parents=(-p HEAD)
if [[ -n "$previous" ]]; then
  git fetch --no-tags origin "$ref"
  [[ $(git rev-parse FETCH_HEAD) == "$previous" ]] || manual_review "The branch moved."
  # Check every branch-only commit, including commits below a bot-authored tip.
  history=$(git log --format='%an <%ae> %cn <%ce>' "HEAD..$previous")
  if [[ -n "$history" ]]; then
    while IFS= read -r identity; do
      [[ "$identity" == "$bot <$email> $bot <$email>" ]] || manual_review "Found a non-bot commit."
    done <<< "$history"
    parents+=(-p "$previous")
  fi
elif [[ -n "$pr" ]]; then
  manual_review "The PR's branch is missing."
fi

git add -- web/public/vendor
if git diff --cached --quiet; then
  # GitHub has no atomic close-if-head-still-matches operation.
  [[ -z "$pr" ]] || manual_review "Upstream matches main. Review the open PR before closing it."
  exit 0
fi

git config user.name "$bot"
git config user.email "$email"
tree=$(git write-tree)
# Keep every previous commit reachable. A concurrent human push rejects this
# ordinary fast-forward push instead of losing work.
if [[ -n "$previous" && $(git rev-parse "$previous^{tree}") == "$tree" ]]; then
  head=$previous
else
  head=$(git commit-tree "$tree" "${parents[@]}" -m "Update vendored third-party scripts")
  git push origin "$head:$ref"
fi
body="$RUNNER_TEMP/vendor-report.md"
{
  echo 'После публикации сайт будет загружать обновлённые локальные копии скриптов аналитики и входа через Telegram. Перед слиянием проверь изменения в них.'
  echo
  echo '- [Google Analytics](https://www.googletagmanager.com/gtag/js?id=G-0FYSMRT6KK)'
  echo '- [Telegram Login](https://oauth.telegram.org/js/telegram-login.js) с нашими правками: локальный OAuth origin и обработка ошибки соединения'
  echo
  echo "[Все изменения]($GITHUB_SERVER_URL/$GITHUB_REPOSITORY/compare/$GITHUB_SHA...$head)"
  echo
  echo '```'
  git diff --stat HEAD "$head" -- web/public/vendor
  echo '```'
} > "$body"
if [[ -n "$pr" ]]; then
  gh pr edit "$pr" --body-file "$body"
else
  gh pr create --base main --head "$branch" --title "Update vendored third-party scripts" --body-file "$body"
fi

# GITHUB_TOKEN pushes do not start pull_request checks. Both CI workflows
# accept explicit dispatch on the bot ref. Their release jobs require main.
for workflow in web.yml build.yml; do
  current=$(git ls-remote origin "$ref" | cut -f1)
  [[ "$current" == "$head" ]] || manual_review "The branch moved before CI."
  gh workflow run "$workflow" --ref "$branch"
done
