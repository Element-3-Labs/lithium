## 1. Server
- [x] 1.1 `migrations/0097_tracking.sql`: `user_trackers`
- [x] 1.2 `src/tracking/`: matching, apply and outgoing, the sync loop; `trakt.rs`, `simkl.rs`, `letterboxd.rs`
- [x] 1.3 `api/tracking.rs`: link, turn off, unlink, sync, Letterboxd import and export; a wake after a finished play
- [x] 1.4 App keys in the metadata settings, service addresses in `ProviderUrls`
- [x] 1.5 Tests in `tests/it/tracking.rs`; regenerate `@lithium/api-client`

## 2. Apps
- [x] 2.1 `@lithium/core` `tracking.ts` and the settings entry, with tests
- [x] 2.2 Web: Settings → Watch history, Letterboxd files, and the keys in the server's settings
- [x] 2.3 Apple TV: Settings → Watch history (no files, no admin settings)
- [x] 2.4 e2e: `apps/web/tests/e2e/watch-history.mjs`

## 3. Website
- [x] 3.1 A "Trakt, Simkl and Letterboxd" entry in the catalog, and a section on the library feature page
