# Design: add-artwork-storage

See the approved plan: storage modes, the migration table, compression (`images::store`), the `written_files` ledger, the write check, the on-demand LRU for `none`, and NFO writing in the Kodi schema.

- **Provider URLs:** `items.poster_remote` and `items.backdrop_remote` keep the provider URLs in every mode, so artwork can be fetched again for `none`, for a quality change, or to recover.
- **Migration:**
  - Each library records its migration state (`artwork_moving`).
  - Items needing work are tracked with `items.artwork_state`: `ok`, or `pending` with the target mode and quality. The job is therefore resumable.
  - The job runs at server start for pending items.
