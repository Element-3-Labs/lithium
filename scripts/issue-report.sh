#!/bin/sh
# Downloads the diagnostic report of a GitHub issue declared from the app (kept 90 days on lithium.stream).
# Usage: scripts/issue-report.sh <issue number> [file]   (prints the report, or writes it to `file`)
# The key: $LITHIUM_REPORTS_TOKEN, else ~/.config/lithium/reports-token. It is never printed.
set -eu
issue=${1:?usage: scripts/issue-report.sh <issue number> [file]}
key_file="$HOME/.config/lithium/reports-token"
token=${LITHIUM_REPORTS_TOKEN:-$(cat "$key_file" 2>/dev/null || true)}
[ -n "$token" ] || { echo "No reports key: set LITHIUM_REPORTS_TOKEN or create $key_file." >&2; exit 1; }
ref=$(gh issue view "$issue" --repo Element-3-Labs/lithium --json body --jq .body | grep -oE 'ref `[0-9a-f-]{36}`' | grep -oE '[0-9a-f-]{36}' | head -n 1 || true)
[ -n "$ref" ] || { echo "Issue #$issue has no diagnostic report (none was sent, or it was declared before reports were kept)." >&2; exit 1; }
# The key goes in on stdin, so it never shows in the process list.
printf 'Authorization: Bearer %s\n' "$token" | curl -sSf -H @- -o "${2:-/dev/stdout}" "https://lithium.stream/api/reports/$ref" ||
  { echo "Report $ref couldn't be downloaded: deleted after 90 days, or the key was refused." >&2; exit 1; }
