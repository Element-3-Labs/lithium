# Proposal

## Why
A film or episode someone started but doesn't want to finish keeps its place in Continue watching and its resume position: its menu only offered "Mark unwatched" once it was fully watched, so there was no way to forget where it was.

## What Changes
- Item menus offer **Mark unwatched** on anything watched **or started** (a resume position). It resets the person's state of the item: not watched, no resume position (the server's `DELETE /items/{id}/watched` already does this).
- A started item offers both Mark watched and Mark unwatched.

## Capabilities

### Modified Capabilities
- `web-ui`: Item menus' actions.

## Impact
- `apps/web/src/components/ItemMenu.tsx`; e2e `apps/web/tests/e2e/title-actions.mjs` (a step on a started movie's tile menu).
