## ADDED Requirements

### Requirement: Playable items
`GET /api/v1/items/{id}/playable` SHALL return the songs and videos an item holds, visible to the caller:
- an artist's, album by album (by year), each album's in track order;
- an album's, in order;
- a song or a video, itself.

`GET /api/v1/libraries/{id}/playable` SHALL return a library's: songs by artist, album and track, videos by title. Both SHALL take `shuffle=true` for a random order across everything, return at most 1000, and include each song's album and artist (names and ids). An item or library the caller can't see SHALL answer `404`.

#### Scenario: An artist's songs
- **WHEN** a person asks for an artist's playable items
- **THEN** they get the songs of the earliest album first, in track order, then the next album's
