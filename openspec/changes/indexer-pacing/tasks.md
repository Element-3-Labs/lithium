## 1. Server
- [x] 1.1 Pacing per site in `acquire/cardigann/site.rs`, from `requestDelay` (1 s by default). Test: three pages paced, two searches at once one at a time.
- [x] 1.2 A third origin, `Automatic`: skips a resting site, not held to the hourly budget. The wanted list's jobs use it; Search now and the releases list stay `Direct`. Test in `tests/it/`.
- [x] 1.3 The rest kept in the database (a migration) and read back at start. Test: a restart keeps it.

## 2. Web
- [x] 2.1 The indexer's line: who waits, and that a person's searches go through.

## 3. Docs and e2e
- [x] 3.1 Website: the indexers guide.
- [x] 3.2 `apps/web/tests/e2e/indexer-catalog.mjs`: the site answers 429; the line says it rests; Try a search still asks it.
