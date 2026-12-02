## 1. Server
- [x] 1.1 `ProviderUrls.listenbrainz_api`; `metadata/listenbrainz.rs` fresh releases (window around today, albums and EPs), rate-limited and parsed with a unit test
- [x] 1.2 Migration 0045 `wanted.release_date`; set at add for albums; daily refresh of album dates while empty or not past
- [x] 1.3 My calendar lists wanted albums with their artist and status; discover calendar gains `kind=album` with "already wanted"
- [x] 1.4 Tests (mock ListenBrainz and MusicBrainz): wanted album on its day with status, discover albums and already wanted, range limits still 400

## 2. Web
- [x] 2.1 `lib/calendar.ts`: music releases from ListenBrainz for a week, the Music kind, "mine" by artist; unit tests for parsing and matching
- [x] 2.2 Calendar page: Music pill, square album entries opening the album; Home's "Coming this week" includes albums by the person's artists
- [x] 2.3 Admin calendar: wanted albums with their artist; discover Music with "Add to wanted"
- [x] 2.4 e2e (Chrome): the Music pill and an album entry opening
