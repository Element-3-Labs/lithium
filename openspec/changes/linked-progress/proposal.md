## Why
A server linked to another one gets its titles' info within a minute, but their posters only when a
page asks for each: a library of 1,189 movies opens as a wall of placeholders, and nothing says that
anything is on its way. A movie with a file on both servers gets nothing at all when this server has
no TMDB key: it stays at "Waiting for a TMDB key".

Implements PRD W4 and the "Linked servers" line of §6 (docs/architecture/federation.md).

## What Changes
- Copying a linked server's catalog is a job ("Copying from Claudy"): it shows on the Jobs page and as
  a pill, and can be paused and cancelled. It copies the info, then downloads every missing poster.
- The library's tooltip and card say how many posters are left, from which server, and how long.
- Open library pages refresh when the info is in, and when the posters are.
- A movie with a file here takes the linked server's info while this server has no TMDB key. It goes
  back to this server's own match once a key is saved, or when the link is removed.

## Capabilities

### New Capabilities
- `linked-servers`: the progress of a link's copy, posters fetched ahead, and info for movies here too.

### Modified Capabilities
- none in `openspec/specs/` (linked servers are specified in unarchived changes; this one supersedes
  `linked-metadata`'s "artwork only on request" and, without a TMDB key, its "a title with files here
  keeps its own match").

## Non-goals
- Backdrops and episode pictures ahead of time: still fetched when shown.
- A jobs pill and library tooltip on Apple TV, which has neither.

## Impact
- Server: `linked.rs`, `api/items.rs`, `api/settings.rs`, `library/mod.rs` (two stats), a migration
  that has every link copied again once.
- Web: `lib/libraries.ts`, `components/LibraryStatus.tsx`. API client regenerated.
- Website: the linked-servers catalog entry and sharing page point.
- Tests: `tests/it/linked.rs`, `apps/web/tests/libraryActivity.test.ts`, e2e
  `apps/web/tests/e2e/linked-servers.mjs`.
