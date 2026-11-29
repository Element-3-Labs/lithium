# Proposal: add-metadata

## Why

Scanned libraries are lists of parsed file names. To browse like Plex, items need canonical titles, overviews, posters, backdrops, genres, episode titles and air dates. PRD **FR-10** asks for free metadata APIs; the decision (see PRD §15 Q2 and the earlier provider discussion) is to rely on free, mostly keyless providers and keep TMDB as the movie source.

Implements PRD **FR-10** (metadata, local image cache, resizing), the metadata part of **W5** (re-match, refresh) and supports **G1** (a browsable, good-looking library) and **G7** (no keys needed for TV and music).

## What Changes

- **Automatic matching** after each scan, in the background:
  - Movies → **TMDB** (requires a free TMDB API key, set by an admin).
  - TV shows, seasons and episodes → **TVmaze** (no key).
  - Artists and albums → **MusicBrainz** + **Cover Art Archive** (no key).
  - Tracks and other videos are not matched.
- Matched items get a canonical title, overview, year/air date, genres, external ids (TMDB, IMDb, TVDB, TVmaze, MusicBrainz), and a poster and backdrop.
- **Images** are downloaded once into the data directory and served by the API, resized on request to a fixed set of widths (cached).
- **Metadata settings** (admin): TMDB API key (write-only) and preferred language.
- **Manual control**: refresh an item's metadata, or match it to a specific provider id when automatic matching picked wrong or nothing.
- Item responses gain metadata fields and image URLs, plus a `metadata_status` (`pending`, `matched`, `unmatched`, `failed`, `none`).
- Provider calls respect rate limits and identify Lithium with a generic User-Agent; no personal data is sent.

## Non-goals

- TVDB, fanart.tv, AniList, Wikidata and addon metadata providers (later; the provider interface allows them).
- People/cast, trailers, ratings, collections, NFO import/export, field locking, per-library provider settings.
- Encrypting the TMDB key at rest (see design risks).

## Capabilities

### New Capabilities
- `metadata`: provider matching per item kind, background processing, images and resizing, settings, refresh and manual match.

### Modified Capabilities
- `library-browsing`: item details include metadata fields, image URLs and metadata status.

## Impact

- **Code:** `src/metadata/{mod,tmdb,tvmaze,musicbrainz,images}.rs`, `src/api/{settings,images}.rs`, `src/api/items.rs`, migration `0004_metadata.sql`, scanner notifies the metadata worker.
- **Dependencies:** reqwest (rustls), image (jpeg/png/webp).
- **Network:** outbound HTTPS to api.themoviedb.org, image.tmdb.org, api.tvmaze.com, static.tvmaze.com, musicbrainz.org, coverartarchive.org.
- **Disk:** images under `<data dir>/images/`.
