#!/bin/bash
# Frees disk space: deletes only what a build or an install makes again (old Rust builds, old Xcode
# caches, unused packages), then lists the big things a person must decide about. See AGENTS.md
# (Housekeeping → Disk space). `pnpm clean`; `pnpm clean --dry-run` only measures.
set -u
cd "$(dirname "$0")/.." || exit 1
dry=${1:-}
run() { if [ "$dry" = --dry-run ]; then echo "  would run: $*" >&2; else "$@"; fi; }
size() { [ -e "$1" ] && du -sh "$1" 2>/dev/null | cut -f1 || echo "-"; }
free() { df -h . | awk 'NR==2 {print $4}'; }
echo "Free before: $(free)"

# Rust: artifacts unused for 7 days, from removed toolchains, then the oldest down to 15 GB per target;
# incremental caches untouched for 3 days.
# No build may run meanwhile (they share the folders).
if pgrep -qf "rustc|cargo-nextest|cargo build"; then
  echo "• Rust: skipped, a build is running"
elif command -v cargo-sweep >/dev/null; then
  for target in . apps/desktop/src-tauri apps/server-app/src-tauri .claude/worktrees/*; do
    [ -d "$target/target" ] || continue
    echo "• Rust $target/target ($(size "$target/target"))"
    # shortcut: cargo-sweep 0.8 fails on a profile without `build/`, which this Cargo no longer makes; drop this once cargo-sweep handles it.
    for profile in "$target"/target/*/; do [ -d "$profile/.fingerprint" ] && mkdir -p "$profile/build"; done
    run cargo sweep --time 7 "$target" >/dev/null
    run cargo sweep --installed "$target" >/dev/null
    run cargo sweep --maxsize 15GB "$target" >/dev/null
    # Incremental caches (cargo-sweep leaves them): one per binary and setting, piling up; rebuilt when needed.
    find "$target"/target/*/incremental -mindepth 1 -maxdepth 1 -mtime +3 -print0 2>/dev/null | while IFS= read -r -d '' d; do run rm -rf "$d"; done
  done
else
  echo "• Rust: skipped, needs cargo-sweep (cargo install cargo-sweep)"
fi

# Xcode's intermediate builds untouched for 14 days. The Apple TV's (Lithium-*) are left to the
# person: Apple TV builds are never deleted by an agent.
derived=~/Library/Developer/Xcode/DerivedData
if [ -d "$derived" ]; then
  echo "• Xcode DerivedData ($(size "$derived")): App-* untouched for 14 days"
  find "$derived" -mindepth 1 -maxdepth 1 -name 'App-*' -mtime +14 -print0 | while IFS= read -r -d '' d; do run rm -rf "$d"; done
fi

# Builds shared by the worktrees (scripts/build-cache.mjs) and marks of passed checks, unused for 7 days.
shared=${LITHIUM_CACHE:-$HOME/.cache/lithium}
if [ -d "$shared/builds" ]; then
  echo "• Shared builds ($(size "$shared/builds")): unused for 7 days"
  find "$shared/builds" "$shared/passed" -mindepth 1 -maxdepth 1 -mtime +7 -print0 2>/dev/null | while IFS= read -r -d '' d; do run rm -rf "$d"; done
fi

# Packages no project uses any more.
if command -v pnpm >/dev/null; then
  echo "• pnpm store ($(size ~/Library/pnpm/store)): packages nothing uses"
  run pnpm store prune >/dev/null
fi
command -v brew >/dev/null && { echo "• Homebrew: old versions and downloads"; run brew cleanup -q >/dev/null 2>&1; }
run git worktree prune

echo "Free after: $(free)"
echo
echo "Left for a person to decide (not deleted):"
echo "  iOS/tvOS simulators      $(size ~/Library/Developer/CoreSimulator/Devices)   xcrun simctl delete unavailable (keep \"Lithium Apple TV\")"
echo "  Android emulators        $(size ~/.android/avd)   Android Studio → Device Manager"
echo "  Xcode archives           $(size ~/Library/Developer/Xcode/Archives)   Xcode → Organizer"
echo "  Apple TV DerivedData     $(du -shc "$derived"/Lithium-* 2>/dev/null | tail -1 | cut -f1)"
echo "  Worktrees:"
git worktree list | sed 1d | sed 's/^/    /'
