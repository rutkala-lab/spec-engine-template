#!/usr/bin/env bash
# Looks for keys with gitleaks: in the new commits of a pull request or a push, otherwise in the whole history.
# Exceptions of a repository stand in its own .gitleaks.toml.
set -euo pipefail

version=8.30.1
sum=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb # of the file for Linux x64

if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
  echo "::error::The checkout has only a part of the history. Set fetch-depth: 0 on actions/checkout."
  exit 1
fi

range=() what="the whole history"
base="${PULL_BASE:-${PUSH_BEFORE:-}}"
if [[ "$base" =~ ^[0-9a-f]{40}$ ]] && git cat-file -e "$base^{commit}" 2>/dev/null; then
  range=(--log-opts="$base..HEAD") what="the commits after ${base:0:8}"
fi

tool="${GITLEAKS:-}"
if [ -z "$tool" ]; then
  dir=$(mktemp -d)
  trap 'rm -rf "$dir"' EXIT
  curl -sSfL --retry 3 --retry-all-errors -o "$dir/gitleaks.tar.gz" \
    "https://github.com/gitleaks/gitleaks/releases/download/v$version/gitleaks_${version}_linux_x64.tar.gz"
  echo "$sum  $dir/gitleaks.tar.gz" | sha256sum -c - >/dev/null
  tar -xzf "$dir/gitleaks.tar.gz" -C "$dir" gitleaks
  tool="$dir/gitleaks"
fi

echo "Looking for keys in $what."
if ! "$tool" git --no-banner --redact --verbose "${range[@]}" .; then
  echo "::error::A key may stand in $what; the log names file and commit. A real key: make it invalid where it was issued, then remove it. No key: add an exception to .gitleaks.toml."
  exit 1
fi
