#!/usr/bin/env bash
# Called inside the bot PR checkout. Only the submitting shop is provisional.
# On failure the runner discards the checkout. Never push an unvalidated merge.
set -euo pipefail
slug=$1
latest=$(git rev-parse --verify "$2^{commit}")
[[ "$slug" =~ ^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$ ]] || exit 1
shop="public/plots/$slug"
test -f "$shop/plot.json" && test -f "$shop/plot.glb" || exit 1
base=$(git merge-base HEAD "$latest")
if [[ "$base" == "$latest" ]]; then exit 0; fi

# A second submitter updating this same shop needs review, not a retry.
if ! git diff --quiet "$base" "$latest" -- "$shop"; then
  echo "Concurrent edit of $slug on main. Leaving the PR open." >&2
  exit 1
fi

# Let Git carry forward the other shops, posters and films. Only discard
# conflicts in the generated files, never in source or media.
git merge --no-commit --no-ff "$latest" || {
  test "$(git rev-parse --verify MERGE_HEAD)" = "$latest" || exit 1
}
generated=(public/plots/lots.json public/plots/index.json public/sitemap.xml)
git restore --source="$latest" --staged --worktree -- "${generated[@]}"
if [[ -n "$(git diff --name-only --diff-filter=U)" ]]; then
  echo "Source conflict during lot retry. Leaving the PR open." >&2
  exit 1
fi
# The normal builder retains existing addresses and gives the unassigned
# shop the next eligible lot. Validation includes the map and media checks.
node scripts/validate-all.mjs
git add -- "${generated[@]}"
git commit -m "Refresh $slug against current main and validate lot assignment [skip ci]"
