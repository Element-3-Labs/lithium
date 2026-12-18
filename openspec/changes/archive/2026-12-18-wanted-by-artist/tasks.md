## 1. Server
- [x] 1.1 `library_artist` lookup (MusicBrainz id, else name) shared by monitored artists and wanted albums
- [x] 1.2 `MonitoredArtist.item_id`/`poster_url`, `WantedEntry.artist_item_id`/`artist_poster_url`; regenerate the API client

## 2. Web
- [x] 2.1 `artistGroups` in `lib/wanted.ts`, unit-tested (`lib/wanted.test.ts`)
- [x] 2.2 Wanted › Music: round artist tiles (`data-media`), the artist's view with their albums, monitoring and Stop monitoring, All artists; the Monitored artists list goes

## 3. Website and tests
- [x] 3.1 Website: the catalog's "Wanted list" and the automation page
- [x] 3.2 e2e `apps/web/tests/e2e/wanted-add.mjs`: artist tiles, the artist's view, a library artist's picture and page link, stop monitoring from the view
