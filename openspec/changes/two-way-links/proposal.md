## Why
Linking is one-way: the server that makes the code shares, the one that pastes it receives. Sharing the other way takes a second code, and the page shows two unrelated entries for the same friend.

Implements PRD W4.

## What Changes
- One link goes both ways. The admin who pastes a code picks which of their libraries the other server sees (none at first), with its streams at once and quality. Each changes it at any time.
- Linked servers is one list: per server, what it shares with you and where that shows, and what you share with it.
- Unlinking ends both ways, from either side.
- Home tells owners and admins of a shared library that shows nowhere yet.
- Links from before become two-way by themselves, sharing nothing new.
- Two servers owning the same film without a TMDB key no longer take its info from each other.

## Capabilities

### Modified Capabilities
- `linked-servers`: both ways, one list, the reminder.

## Non-goals
- Music libraries.
- Passing a linked server's titles on to a third one.

## Impact
- Server: migration 0106, `linked.rs`, `api/linked.rs` (`/federation/back`), `api/warnings.rs`, `api/items.rs`. API client regenerated.
- Web: the Linked servers page and the overview's panel. Apple TV has no server settings.
- Website: the sharing page, the catalog. e2e: `apps/web/tests/e2e/linked-servers.mjs`.
