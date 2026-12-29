#!/usr/bin/env bash
# Kept in every case: the default branch, a protected branch, a branch that an open pull request starts from or goes
# into, and a branch with commits added after its merge.
set -euo pipefail

# shellcheck disable=SC2153 # MERGED comes from action.yml
if [ "$EVENT" = pull_request ] && { [ "$MERGED" != true ] || [ "$HEAD_REPO" != "$REPO" ]; }; then
  echo "Nothing to delete: not merged, or the branch is in a fork."
  exit 0
fi

# Each answer goes into a variable first, so that a failed request stops the script before anything is deleted.
main=$(gh api "repos/$REPO" --jq .default_branch)
branches=$(gh api "repos/$REPO/branches?per_page=100" --paginate --jq '.[] | "\(.name) \(.commit.sha) \(.protected)"')
open=$(gh api "repos/$REPO/pulls?state=open&per_page=100" --paginate --jq '.[] | .head.ref, .base.ref')
if [ "$EVENT" = pull_request ]; then
  merged="$HEAD_REF $HEAD_SHA"
else
  # shellcheck disable=SC2016 # jq reads $ENV.REPO
  merged=$(gh api "repos/$REPO/pulls?state=closed&per_page=100" --paginate \
    --jq '.[] | select(.merged_at != null and .head.repo.full_name == $ENV.REPO) | "\(.head.ref) \(.head.sha)"')
fi

count=0 failed=0
while read -r name sha protected; do
  grep -qxF -- "$name $sha" <<<"$merged" || continue
  if [ "$name" = "$main" ] || [ "$protected" = true ] || grep -qxF -- "$name" <<<"$open"; then
    echo "::notice title=branch kept::$name is still in use"
    continue
  fi
  path=$(jq -rn --arg name "$name" '$name | @uri | gsub("%2F"; "/")')
  if gh api -X DELETE "repos/$REPO/git/refs/heads/$path" >/dev/null; then
    echo "::notice title=branch deleted::$name"
    count=$((count + 1))
  else
    echo "::warning title=branch not deleted::$name"
    failed=$((failed + 1))
  fi
done <<<"$branches"
echo "::notice title=branch cleanup::$count deleted, $failed not deleted"
