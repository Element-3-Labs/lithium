## 1. Server

- [x] 1.1 `api/musicbrainz.rs`: `GET /musicbrainz` with an allow-list of paths and query keys, the server's MusicBrainz pace and retries, a six-hour shared cache; MusicBrainz's "not found" answers `null`, busy past retries `503`
- [x] 1.2 Integration tests (`tests/it/`): allow-list (`400`), `401`, the cache (one MusicBrainz call for two asks), busy (`503`)
- [x] 1.3 OpenAPI document and the regenerated `packages/api-client`

## 2. Apps

- [x] 2.1 Core: MusicBrainz reads go through the configured server, else directly (old server, none); unit test
- [x] 2.2 Web (`lib/discover/configure.ts`) and Apple TV (`lib/discover.ts`) give core their signed-in server

## 3. Checks

- [x] 3.1 e2e: `apps/web/tests/e2e/search-filters.mjs` finds "A Perfect Circle" through the server (a stub MusicBrainz behind `LITHIUM_MUSICBRAINZ_URL`); `no-tracking`, `discover` and `artist-requests` still pass
- [x] 3.2 Website: the Discover feature page says music searches are shared through the server (the CHANGELOG is written at release)
