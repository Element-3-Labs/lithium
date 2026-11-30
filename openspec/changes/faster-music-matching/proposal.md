# Proposal

## Why

A music library of about 2,200 albums takes more than four hours to match (FR-10). Each album runs one MusicBrainz search, then downloads its cover before the next item starts. MusicBrainz allows one request per second (FR-10, "Rate limits and privacy"), so it sits idle while covers download from archive.org (about 2 s each, through two redirects). When MusicBrainz is busy and turns requests away, every extra request adds more 503s and more `failed` albums.

## What Changes

- An album whose artist is matched is matched against that artist's albums and EPs, fetched once per artist with one MusicBrainz request, instead of one search per album. When none of them fits the album's title, the server falls back to the title search as today (singles, compilations, artists with very large catalogues).
- Matching handles up to four items at a time. MusicBrainz still gets at most one request per second, but cover downloads, artwork compression and palette extraction no longer hold the next request back.
- Retries after a busy answer (503, 429) also count against the provider's rate limit, so four items in flight never push MusicBrainz past one request per second.

## Non-goals

- Another music provider (Deezer, iTunes, TheAudioDB). This change only uses MusicBrainz better.
- Faster cover downloads: Cover Art Archive stays the cover source.
- Track-level metadata.

## Capabilities

### New Capabilities

### Modified Capabilities
- `metadata`: "Automatic matching" states that albums of a matched artist are matched against the artist's albums, with the title search as a fallback; "Rate limits and privacy" states that retries count against the rate limit.

## Impact

- Server: `metadata/mod.rs` (`run` processes a batch four items at a time; the per-run show cache becomes shared; album candidates come from a per-run cache of the artist's albums; retries go through the provider's limiter), `metadata/musicbrainz.rs` (reuses `artist_albums`, added by the in-progress `discover` change, or adds it if `discover` has not landed).
- Tests: `tests/metadata.rs` mock gains the release-group browse endpoint; a test counts MusicBrainz requests for an artist with several albums.
- No API, database or UI changes.
