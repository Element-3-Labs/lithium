## Why
Plex and Jellyfin let an admin correct any field of a title and keep it through refreshes. In Lithium only the content rating could be set by hand; a wrong title, summary or genre came back on every refresh.

## What Changes
- `PATCH /api/v1/items/{id}/metadata` (admins): title, sort title, year, release date, tagline, summary, genres, studios and tags. Each field given is locked; `unlock` gives fields back to the providers and refreshes the title.
- Refreshes (provider matches, NFO files, details, music genres) leave locked fields alone. A locked title, summary or tagline is also shown as is to people who read descriptions in another language.
- Items carry `locked`, `tags` and `sort_title`.
- Web: "Edit info…" in a title's "⋯" (admins): every field, "Set by hand · Unlock" beside each locked one; the Details section lists tags and what was set by hand. Edits go to the activity log.
- Apple TV: none (editing is an admin task, done in the web and desktop apps; Apple TV has no admin tools).

## Impact
- Server: `migrations/0094_metadata_edits.sql`; `api/edits.rs`; `metadata/mod.rs` and `library/genres.rs` (locks honoured); `api/items.rs` (`locked`, `tags`, `sort_title`; translations). Tests in `tests/it/metadata.rs`.
- Web: `components/title/EditMetadataDialog.tsx`, `pages/title/[ref].tsx`.
- e2e: `apps/web/tests/e2e/edit-metadata.mjs`.
- Website: the catalog's Library section and the library feature page.
