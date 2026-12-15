# Design

## Context
`linked::sync` copies a shared library's catalog into a local library (`place`), and the metadata
worker is then asked to match the new titles. Movies are only matched with a TMDB key
(`metadata/mod.rs` `TO_MATCH`). Artwork comes only from the catalog's provider URLs, fetched live
from the provider on each request. The sharing server already serves every item's artwork at
`/api/v1/items/{id}/images/{kind}`, and the link account can see the shared libraries' items.

## Goals / Non-Goals
**Goals:** link-only titles complete with no provider key; their artwork from the linked server,
stored here; updates on the linked server come across; locks hold.
**Non-Goals:** cast, translations, merging into local titles that have files.

## Decisions
- **Remember the remote item.** `items.link_id` and `link_remote_id` on link-only titles, seasons and
  episodes. Without them nothing can ask the linked server about the item. Rejected: re-deriving it
  from `match_key` (only videos carry the remote id there).
- **New status `linked`.** It keeps these titles out of the match and details passes and off the
  Matches page's "pending", without faking a `matched` that refresh paths would act on.
- **Update when `updated` changes.** The catalog sends `metadata_updated_at`; the copy stores it in
  `link_updated` and rewrites the fields only when it differs, through `unless_locked`. It also drops
  the stored artwork then, so the new artwork is fetched. Cheap on the 1-minute sync.
- **Artwork through the link, fetched on request.** `image_file` asks the linked server (via
  `linked::send`, the link's token) when it has no stored copy, then stores the bytes with
  `Agent::store_artwork` through a new `Source::Bytes`. That keeps the library's artwork settings,
  the palette and the stored-copy logic in one place. Rejected: downloading every title's artwork
  during the sync (1000+ requests at once over the link, for titles nobody opens); the catalog's
  provider URLs (miss the owner's own artwork, need access to TMDB).
- **`link_poster` / `link_backdrop` flags** say an image exists there, so the image URL is given
  only when a request can succeed.

## Risks / Trade-offs
- An image fetched while the linked server is offline is a 404 until it's back: nothing remembers
  the failure, so the next request retries.
- A link-only title can no longer be re-matched here; the fix is on its own server.
- Migration number 0098 leaves 0095–0097 to the changes made alongside it.
