# Proposal

## Why
Fixing hundreds of unmatched or doubtful titles one dialog at a time is slow: open the dialog, click a result, close it, find the next row.

## What Changes
- The Fix match dialog works from the keyboard: the title field has focus, results follow the typing, ↓/↑ pick one, Enter chooses it. On a doubtful title, choosing the current entry confirms it.
- The dialog shows the file, library and why the title is listed.
- Matches → "Fix one by one" (or a row's "Fix…") walks through the list: after a choice or a skip (⇧Enter) the next title opens at once, more are loaded as needed, and the walk ends on the list.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `web-ui`: fixing matches one after another.

## Impact
Web only: `FixMatchDialog`, `pages/server/[key]/matches.tsx`, e2e `matches.mjs`. The server endpoints already exist.
