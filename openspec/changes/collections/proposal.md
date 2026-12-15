## Why
Plex and Jellyfin group films into collections: box sets made from TMDB (all the Matrix films), lists made by hand, and smart collections built from rules. Lithium had only playlists, which belong to one person and don't show in a library.

## What Changes
- A matched film that TMDB puts in a box set joins that box set's collection in its library; the collection is made when the first film joins, and deleted when its last film leaves. A box set shows once it holds two titles.
- Admins make collections in a movies, shows or videos library: a list (titles added by hand) or a smart collection (the smart-playlist rules, held to that library and its kind). They rename, describe, edit the rules, and delete them.
- API: `GET /api/v1/libraries/{id}/collections`, `POST` (admins); `GET /api/v1/collections/{id}`, `PATCH` and `DELETE` (admins); `PUT` and `DELETE /api/v1/collections/{id}/items/{item}` (admins, lists only); `GET /api/v1/items/{id}/collections`. Changes go to the activity log.
- Web: a Collections row at the top of a library (with "New collection" for admins), a collection page (`/collections/<server>/<id>`) whose Back goes to its library, "Part of …" on a title's page, and "Add to collection…" in a title's "⋯" (admins).
- Apple TV: the Collections row, the collection page and "Part of …"; making and editing them stays in the web and desktop apps.

## Impact
- Server: `migrations/0093_collections.sql`; `api/collections.rs`; `metadata/` (TMDB's `belongs_to_collection` in `Details`, saved by `store_details`); `api/playlists.rs` (the rule engine shared, a `show` kind); `audit.rs`. Tests in `tests/it/metadata.rs`.
- Web: `components/collections/`, `pages/collections/[server]/[id].tsx`, the library and title pages, `RuleEditor` (`within` a library).
- Apple TV: `components/Collections.tsx`, `app/(app)/collections/[server]/[id].tsx`, the library and title screens.
- e2e: `apps/web/tests/e2e/collections.mjs`.
- Website: the catalog's Library section and the library feature page.
