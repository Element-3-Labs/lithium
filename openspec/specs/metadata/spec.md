# metadata Specification

## Purpose
Enriches indexed items with metadata and artwork from free online providers, in the background, and lets admins configure providers and correct matches.

## Requirements

### Requirement: Providers per item kind
The server SHALL match movies with TMDB, TV shows with TVmaze, and artists and albums with MusicBrainz (album covers from the Cover Art Archive). Seasons and episodes SHALL take their metadata from their show's TVmaze match by season and episode number. Tracks and other videos SHALL have metadata status `none`. Movies SHALL stay `pending` while no TMDB API key is configured.

#### Scenario: Show without any key
- **WHEN** a TV library is scanned on a server without any API key
- **THEN** its shows, seasons and episodes get titles, overviews and images from TVmaze

#### Scenario: Movies wait for a key
- **WHEN** a movie library is scanned without a TMDB key
- **THEN** its movies stay `pending`, and are matched once an admin sets a TMDB key

### Requirement: Automatic matching
After every scan, and on server start, the server SHALL process items whose metadata is `pending`, and items `failed` more than one hour ago, in the background. Movies SHALL be matched by title and year (preferring an exact year), shows by title, artists by name, albums by title and artist. A match SHALL set the canonical title, overview, year or air date, genres, external ids, poster and backdrop when the provider has them, and status `matched`. No result SHALL set `unmatched`; a provider or network error SHALL set `failed`. The title parsed from the file SHALL keep identifying the item in later scans.

#### Scenario: Movie match
- **WHEN** "The Matrix" (1999) is pending and a TMDB key is set
- **THEN** it becomes `matched` with TMDB's overview, poster and its TMDB and IMDb ids

#### Scenario: Provider down
- **WHEN** a provider request fails
- **THEN** the item is `failed`, and is retried after at least one hour

### Requirement: Rate limits and privacy
Requests to MusicBrainz SHALL be at most one per second; requests to TVmaze at most two per second. Every provider request SHALL carry a User-Agent naming Lithium and its version, and SHALL NOT contain any user's personal data (names, email addresses, usernames).

#### Scenario: Large music library
- **WHEN** 100 albums are pending
- **THEN** MusicBrainz receives at most one request per second

### Requirement: Images
Matched posters and backdrops SHALL be downloaded once into the data directory. `GET /api/v1/items/{id}/images/{poster|backdrop}` SHALL serve them to users who can see the item, with a long-lived cache header. With `?width=N` the server SHALL return a JPEG resized to the smallest of 160, 320, 480, 640, 960, 1280 or 1920 pixels wide that is at least N (or the largest), and SHALL cache each resized variant on disk. A missing image SHALL respond `404`.

#### Scenario: Thumbnail for a TV grid
- **WHEN** a client requests a poster with `width=300`
- **THEN** it receives a 320-pixel-wide JPEG, and a second request is served from the cache

### Requirement: Metadata settings
`GET /api/v1/settings/metadata` and `PUT /api/v1/settings/metadata` (admins only) SHALL read and update the TMDB API key and the metadata language (default `en-US`). The key SHALL never be returned; reads SHALL report only whether one is configured. Setting a key SHALL start matching pending movies.

#### Scenario: Key is write-only
- **WHEN** an admin sets a TMDB key and reads the settings
- **THEN** the response says a key is configured and does not contain it

### Requirement: Refresh and manual match
`POST /api/v1/items/{id}/metadata/refresh` (admins) SHALL re-run automatic matching for a movie, show, artist or album and, for a show, its seasons and episodes. `PUT /api/v1/items/{id}/metadata/match` with a provider id (TMDB id for movies, TVmaze id for shows, MusicBrainz id for artists and albums) SHALL match the item to exactly that entry. An id the provider does not know SHALL respond `400`.

#### Scenario: Fix a wrong match
- **WHEN** an admin matches a movie to TMDB id 603
- **THEN** the item shows TMDB entry 603's title, overview and poster

### Requirement: Artwork palette
When a poster is stored for an item, the server SHALL derive a palette from it: a `background` colour dark enough for light text (WCAG AA for white text), an `accent` colour that is vivid, taken from the poster's dominant vivid colour (a contrasting hue only when it covers a real share of the poster), never in the green or red hues the UI reserves for success and danger, and with at least 3:1 contrast against that background, and a `text` colour for use on the accent. Item responses SHALL include the palette as `colors` (hex values), or `null` when the item has no poster. Replacing the poster SHALL replace the palette.

#### Scenario: Poster palette
- **WHEN** a mostly deep-blue poster with an orange title is downloaded
- **THEN** the item's `colors` has a dark blue background and an orange accent

#### Scenario: Readable on any poster
- **WHEN** a nearly white poster is downloaded
- **THEN** its background colour is still dark enough for white text

#### Scenario: Small logo is not the accent
- **WHEN** a mostly yellow poster with a small green logo is downloaded
- **THEN** the accent is yellow, not green

### Requirement: Ratings from providers
With a TMDB key, the metadata agent SHALL fetch a content rating:
- for movies, from TMDB release dates;
- for shows, from TMDB TV content ratings, found through the show's TVDB or IMDb id.

It SHALL prefer the metadata language's region, then US, then any region whose rating maps to an age. Items matched before this change SHALL get ratings in the background without a full refresh.

#### Scenario: Movie certification
- **WHEN** a movie is matched on TMDB and its US release is rated `PG-13`
- **THEN** the item has content rating `PG-13` and minimum age 13
