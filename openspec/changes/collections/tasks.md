## 1. Server
- [x] 1.1 `migrations/0093_collections.sql`: `collections` and `collection_items`
- [x] 1.2 TMDB's `belongs_to_collection` in `Details`; `store_details` keeps box sets (`set_box_set`)
- [x] 1.3 `api/collections.rs`: list, read, make, change, delete, add and take out; the title's collections; admin marks and activity log
- [x] 1.4 Tests in `tests/it/metadata.rs`; regenerate `@lithium/api-client`

## 2. Web
- [x] 2.1 Collections row and "New collection" on a library; the collection page; "Part of"; "Add to collection…"
- [x] 2.2 e2e: `apps/web/tests/e2e/collections.mjs`

## 3. Apple TV
- [x] 3.1 Collections row, collection screen and "Part of"

## 4. Website
- [x] 4.1 A "Collections" entry in the catalog, and a point on the library feature page
