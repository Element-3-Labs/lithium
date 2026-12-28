#!/bin/bash
# A worktree ready to work in, with nothing to compile again: `pnpm worktree <branch>` makes
# .claude/worktrees/<branch> (a new branch from main, or the branch if it exists), with the main
# checkout's Rust builds, its ignored .env files and the packages.
set -euo pipefail
branch=${1:-}
[ -n "$branch" ] || { echo "Usage: pnpm worktree <branch>" >&2; exit 2; }
here=$(cd "$(dirname "$0")/.." && pwd)
main=$(git -C "$here" worktree list --porcelain | sed -n '1s/^worktree //p')
dir="$main/.claude/worktrees/${branch//\//-}"
[ -e "$dir" ] && { echo "$dir exists already" >&2; exit 1; }

if git -C "$main" show-ref --verify --quiet "refs/heads/$branch"; then
  git -C "$main" worktree add "$dir" "$branch"
else
  git -C "$main" worktree add -b "$branch" "$dir" main
fi

# The web build's TMDB key, and the like.
(cd "$main" && find apps -maxdepth 2 -name '.env*' ! -name '.env.example' -type f) | while IFS= read -r file; do
  [ -e "$dir/$file" ] || cp -p "$main/$file" "$dir/$file"
done

# The Rust builds, as APFS clones: no disk used until a file changes. Each worktree has its own
# target/: one shared by all would have a single lock, and one branch's server over another's.
if [ -d "$main/target" ]; then
  # Not in the middle of a build: Cargo keeps its lock file open while it builds.
  busy() { lsof -t "$main"/target/*/.cargo-lock >/dev/null 2>&1; }
  for _ in $(seq 1 60); do
    busy || break
    echo "• waiting for the build running in $main"
    sleep 5
  done
  if busy; then
    echo "• a build is still running in $main: this worktree compiles its own"
  elif ! cp -Rcp "$main/target" "$dir/target"; then
    echo "• the builds couldn't be cloned: this worktree compiles its own"
    rm -rf "$dir/target"
  else
    # Cargo compares dates: files older than a build cloned from another branch would pass for built.
    find "$dir/crates" "$dir/Cargo.toml" "$dir/Cargo.lock" -type f -exec touch {} +
  fi
fi

(cd "$dir" && pnpm install --frozen-lockfile --prefer-offline)
echo "Ready: $dir"
