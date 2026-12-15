## 1. Server
- [x] 1.1 `migrations/0099_optimized.sql`: `libraries.optimize`, `optimized_versions`
- [x] 1.2 `src/optimized.rs`: the job (paused while something plays), `for_playback`
- [x] 1.3 `api/optimized.rs`: list, ask for a title, keep a library optimized, remove
- [x] 1.4 `api/stream.rs`: a ready version replaces a conversion; subtitles from the library file
- [x] 1.5 Tests in `tests/it/optimized.rs`; regenerate `@lithium/api-client`

## 2. Apps
- [x] 2.1 Web: Settings → Optimized versions, and Optimize for phones or TVs in the title menu
- [x] 2.2 Apple TV: no server administration there; its playback benefits from the server
- [x] 2.3 e2e: `apps/web/tests/e2e/optimized-versions.mjs`

## 3. Website
- [x] 3.1 An "Optimized versions" entry in the catalog, and a point on the streaming feature page
