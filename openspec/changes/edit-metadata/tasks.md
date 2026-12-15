## 1. Server
- [x] 1.1 `migrations/0094_metadata_edits.sql`: `locked` and `tags` on items
- [x] 1.2 `api/edits.rs`: `PATCH /items/{id}/metadata` with validation, locks and unlocks; admin mark and activity log
- [x] 1.3 Refreshes keep locked fields (`metadata/mod.rs`, `library/genres.rs`); translations don't override them
- [x] 1.4 Tests in `tests/it/metadata.rs`; regenerate `@lithium/api-client`

## 2. Web
- [x] 2.1 "Edit info…" dialog with unlocks; tags and locks in Details
- [x] 2.2 e2e: `apps/web/tests/e2e/edit-metadata.mjs`

## 3. Website
- [x] 3.1 An "Edit info by hand" entry in the catalog, and a point on the library feature page
