#!/bin/bash
# Copyright (c) 2026 hebertluiz | SPDX-License-Identifier: MIT
set -euo pipefail

if [ "$#" -ne 2 ] || { [ "$1" != "prepare" ] && [ "$1" != "dev" ] && [ "$1" != "main" ]; }; then
  echo "Usage: $0 <prepare|dev|main> <version>" >&2
  exit 1
fi

cd "$(git rev-parse --show-toplevel)"
action="$1"
version="$2"
branch="$(node scripts/release-rules.mjs classify "v$version")"

if [ "$action" = prepare ]; then
  node scripts/release-rules.mjs prepare "v$version" >/dev/null
  echo "Updated version to $version. Review and commit the changes, then merge them into $branch."
  exit 0
fi

if { [ "$action" = dev ] && [ "$branch" != develop ]; } ||
   { [ "$action" = main ] && [ "$branch" != main ]; }; then
  echo "Error: dev requires a pre-release version; main requires a stable version." >&2
  exit 1
fi
if [ "$(git branch --show-current)" != "$branch" ]; then
  echo "Error: check out $branch before creating this tag." >&2
  exit 1
fi
if [ -n "$(git status --porcelain)" ]; then
  echo "Error: commit or otherwise resolve working tree changes before creating a tag." >&2
  exit 1
fi

git fetch --no-tags origin "$branch:refs/remotes/origin/$branch"
if [ "$(git rev-parse HEAD)" != "$(git rev-parse "refs/remotes/origin/$branch")" ]; then
  echo "Error: local $branch must match origin/$branch." >&2
  exit 1
fi
node scripts/release-rules.mjs verify "v$version" >/dev/null
git tag -a "v$version" -m "Release $version"
git push origin "refs/tags/v$version"
echo "Pushed v$version; check GitHub Actions for the release."
