# Proposal

## Why

Artists never show artwork, because MusicBrainz, the only music provider (FR-10), has no artist images. Music libraries open on a grid of blank artist tiles, while albums already get covers. Adding an artist-image provider would add a third-party dependency for a cosmetic gain.

## What Changes

- An artist with no picture of its own shows the cover of its newest album (by release date) that has a cover.
- An artist picture the owner provides (for example `artist.jpg` next to the media) still wins.
- This applies everywhere a poster URL is listed: library grids, item pages, library cards, statistics and the doubtful-match list.

## Non-goals

- Real artist photos from any provider (TheAudioDB, fanart.tv, Deezer).
- An artist backdrop.
- An artist colour palette taken from the album cover.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `metadata`: the "Images" requirement adds the artist poster fallback.

## Impact

- `crates/lithium-server/src/api/items.rs`: a shared `poster_url(alias)` SQL expression, also used by `api/stats.rs`, `api/matches.rs` and `library/mod.rs` (replacing four copies).
- No new provider, no schema change and no UI change.
