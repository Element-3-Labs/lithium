## Why
A server that links another server's libraries copies only a thin catalog, then waits for its own
TMDB match. A server without a TMDB key never matches the linked movies: they stay "pending" with no
poster (1190 of them on a test server). A server with a key re-fetches from TMDB what the linked
server already matched. The linked server's metadata and artwork should simply come across.

Implements PRD W4 and the "Linked servers" line of §6 (docs/architecture/federation.md).

## What Changes
- The catalog sends each title's full info: genres, tagline, runtime, studios, scores, air date,
  trailer, colors, when it was last updated, and whether it has a poster and a backdrop. It also
  sends each episode's id, its season's id, overview and air date. Every new field is optional, so
  older servers keep working both ways.
- A title that exists here only through a link is no longer matched here (status `linked`). It
  takes its info from the linked server on every sync that finds it updated, except fields an admin
  locked.
- Its poster, backdrop, and its seasons' and episodes' images come from the linked server's own
  image endpoint, over the link, and are stored here. They come whatever their source is there
  (provider, the owner's files, NFO), and need no access to TMDB from here.
- A title that also has files here keeps its own match; the link only adds sources (unchanged).
- "Fix match" is hidden on a linked title: its match is fixed on its own server.

## Capabilities

### New Capabilities
- `linked-servers`: a linked title's metadata and artwork come from its server.

### Modified Capabilities
- none in `openspec/specs/` (linked servers were specified in unarchived changes; this one
  supersedes `linked-artwork`'s provider-host-only rule for link-only titles).

## Non-goals
- Cast and crew (`item_credits`, people's photos) and translations: a later step, the same way.
- Merging a linked title's info into a local title that has files here.

## Impact
- Migration `0098_linked_metadata.sql`: `items.link_id`, `link_remote_id`, `link_updated`,
  `link_poster`, `link_backdrop`; existing link-only titles set to `linked`; a full re-copy.
- Server: `linked.rs` (catalog structs, `place`, `child`, new `artwork`), `api/linked.rs` (catalog),
  `api/items.rs` (image URLs and serving), `metadata/storage.rs` (store given bytes), the metadata
  worker and Matches page (`linked` status).
- Web and Apple TV: "Fix match" hidden for `linked` titles. API client regenerated.
- Website: the linked-servers point on the sharing page and its catalog entry.
- Tests: `tests/it/linked.rs`, e2e `apps/web/tests/e2e/linked-servers.mjs`.
