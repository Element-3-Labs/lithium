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
After every scan, and on server start, the server SHALL process items whose metadata is `pending`, and items `failed` more than one hour ago, in the background. Movies SHALL be matched by title and year, shows by title, artists by name, albums by title and artist. The provider's candidates SHALL be scored rather than taken in order:
- **title:** case, punctuation, accents and articles ignored; the original title counts too;
- **year:** exact best, ±1 close; any other year counts against a candidate without ruling it out;
- **popularity;**
- **runtime:** for movies, the file's real duration against the candidate's runtime.

The best candidate SHALL win. The item SHALL keep a match confidence (0–100) and the reasons that count against it. A match with confidence under 60, or with a close runner-up, is *doubtful*. A match SHALL set the canonical title, overview, year or air date, genres, external ids, poster and backdrop when the provider has them, and status `matched`. No result SHALL set `unmatched`; a provider or network error SHALL set `failed`. The title parsed from the file SHALL keep identifying the item in later scans.

#### Scenario: Movie match
- **WHEN** "The Matrix" (1999) is pending and a TMDB key is set
- **THEN** it becomes `matched` with TMDB's overview, poster and its TMDB and IMDb ids

#### Scenario: A remaster's year
- **WHEN** `SEVEN (2020)/SEVEN (2020).mkv` runs 127 minutes and TMDB has *Se7en* (1995, 127 min, very popular) and *Seven* (2020, 92 min)
- **THEN** it matches *Se7en* (1995) and is doubtful because the year differs from the file's

#### Scenario: Provider down
- **WHEN** a provider request fails
- **THEN** the item is `failed`, and is retried after at least one hour

### Requirement: Rate limits and privacy
Requests to MusicBrainz SHALL be at most one per second; requests to TVmaze at most two per second. Every provider request SHALL carry a User-Agent naming Lithium and its version, and SHALL NOT contain any user's personal data (names, email addresses, usernames).

#### Scenario: Large music library
- **WHEN** 100 albums are pending
- **THEN** MusicBrainz receives at most one request per second

### Requirement: Images
Matched posters and backdrops SHALL be downloaded once into the data directory. `GET /api/v1/items/{id}/images/{poster|backdrop}` SHALL serve them to users who can see the item, with a long-lived cache header. With `?width=N` the server SHALL return a JPEG resized to the smallest of 160, 320, 480, 640, 960, 1280 or 1920 pixels wide that is at least N (or the largest), and SHALL cache each resized variant on disk. A missing image SHALL respond `404`. An artist without a poster of its own SHALL list as its `poster_url` the poster of its newest album (by release date, then most recently added) that has one.

#### Scenario: Thumbnail for a TV grid
- **WHEN** a client requests a poster with `width=300`
- **THEN** it receives a 320-pixel-wide JPEG, and a second request is served from the cache

#### Scenario: Artist shows its newest album
- **WHEN** a music library has `Daft Punk/Discovery/…` and Discovery has a cover, but Daft Punk has no picture
- **THEN** Daft Punk's `poster_url` is Discovery's poster URL, and fetching it returns the cover

### Requirement: Metadata settings
`GET /api/v1/settings/metadata` and `PUT /api/v1/settings/metadata` (admins only) SHALL read and update the TMDB API key and the metadata language (default `en-US`). The key SHALL never be returned; reads SHALL report only whether one is configured. Setting a key SHALL start matching pending movies.

#### Scenario: Key is write-only
- **WHEN** an admin sets a TMDB key and reads the settings
- **THEN** the response says a key is configured and does not contain it

### Requirement: Refresh and manual match
`POST /api/v1/items/{id}/metadata/refresh` (admins) SHALL re-run automatic matching for a movie, show, artist or album and, for a show, its seasons and episodes. `PUT /api/v1/items/{id}/metadata/match` with a provider id (TMDB id for movies, TVmaze id for shows, MusicBrainz id for artists and albums) SHALL match the item to exactly that entry. An id the provider does not know SHALL respond `400`. A manual match SHALL count as checked, with confidence 100. A fixed or confirmed match SHALL also be saved next to the media, so it survives renamed folders, a re-added library, a lost database and other apps:
- **No NFO, or only one Lithium wrote:** it SHALL be written. That's the full NFO when the library writes NFOs, otherwise a small one with just the title, year and ids, which is kept even with NFO writing off.
- **The owner's own NFO:** only its ids SHALL be replaced.
- **A folder that can't be written:** the fix SHALL stay on the server.

`ItemDetail.match_saved_to` SHALL name the NFO holding the fix, or be null. For admins:
- `GET /api/v1/items/{id}/metadata/candidates?q=&year=` SHALL return the provider's scored results for the item's kind, with poster, title, year and overview, the current match marked;
- `POST /api/v1/items/{id}/metadata/confirm` SHALL mark the current match as checked;
- `GET /api/v1/matches?library=` SHALL list the server's unmatched and doubtful titles not yet checked, least confident first, with the file, the current match, the reasons and the best alternative.
- `POST /api/v1/matches/check?library=` SHALL queue every match never judged (except ids from the person's own `.nfo` files) to be weighed against the provider's other candidates in the background. This keeps the match and flags it, with the better candidate, when another one fits clearly better. A refresh of such a title SHALL do the same. Films SHALL be judged against the title and year their file names give.

#### Scenario: Fix a wrong match
- **WHEN** an admin matches a movie to TMDB id 603
- **THEN** the item shows TMDB entry 603's title, overview and poster

#### Scenario: Confirm a doubtful match
- **WHEN** an admin confirms the match of a doubtful title
- **THEN** it no longer appears in `GET /matches`

#### Scenario: The fix comes back with the library
- **WHEN** an admin fixes *SEVEN* to TMDB 807, then removes the library and adds the folder again
- **THEN** it matches TMDB 807 again without a search, from `SEVEN (2020).nfo`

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

### Requirement: Details and scores
Matched movies and shows SHALL get, when providers have them:
- runtime, tagline, and studios or networks;
- scores: TMDB (with the TMDB key) and TVmaze (shows, no key), plus IMDb, Rotten Tomatoes and Metacritic with an optional OMDb key.

Each score SHALL carry its source, value, scale and, when known, the number of votes. Items matched before this change SHALL get details in the background.

#### Scenario: Movie details
- **WHEN** a movie is matched on TMDB and an OMDb key is set
- **THEN** it has a TMDB score, an IMDb score, a runtime and a cast

### Requirement: Optional TVDB and OMDb providers
Admins SHALL be able to set a TVDB API key and PIN, and an OMDb API key, in the metadata settings. They are write-only, like the TMDB key.

TVDB SHALL add cast and content ratings for shows with a TVDB id. OMDb SHALL add IMDb, Rotten Tomatoes and Metacritic scores for items with an IMDb id. When OMDb refuses the key or the daily limit is reached, OMDb lookups SHALL pause for 24 hours without failing other metadata.

#### Scenario: OMDb limit reached
- **WHEN** OMDb answers 401 during a run
- **THEN** the remaining items still get TMDB and TVmaze details, and OMDb is not called again for 24 hours

### Requirement: Refresh metadata
Admins SHALL be able to refresh metadata with `POST` on `/api/v1/items/{id}/metadata/refresh`, `/api/v1/libraries/{id}/metadata/refresh` or `/api/v1/metadata/refresh`, with `mode` set to:
- `missing` (default): unmatched items are searched again; only absent details are fetched.
- `replace`: all details and artwork are fetched again.

Both modes SHALL keep existing matches: matched items are fetched by their provider id, never searched by title. The response SHALL be `202` with the number of items queued. Library responses SHALL report `metadata_refreshing`, the items still queued. Users SHALL get `403`.

#### Scenario: Refresh keeps a hand-made match
- **WHEN** an admin fixed a movie's match by hand and then replaces all info of its library
- **THEN** the movie keeps that match, with fresh details

#### Scenario: Fill in missing info is quick
- **WHEN** an admin fills in missing info for a library whose items all have details
- **THEN** nothing is queued and no provider is called

### Requirement: Episode pictures
Episodes SHALL NOT take images from metadata providers. An episode with a media file SHALL list a `poster_url`. Its image SHALL be, in order: the owner's picture next to the episode; otherwise a frame of the episode's video taken about 20% into it, made on the first request and then served from the server's cache; otherwise the show's backdrop. A file whose frame cannot be made SHALL NOT be tried again until the file changes. At most two frames SHALL be made at the same time. An episode's colours SHALL be its season's, or its show's when the season has none. Episode images stored from providers before this change SHALL be removed, except files the owner put there.

#### Scenario: First look at a season
- **WHEN** a user opens a season whose episodes have files and no pictures of their own
- **THEN** each episode row shows a frame of that episode, and asking again serves the same frame from the cache

#### Scenario: Matching episodes downloads nothing
- **WHEN** a show matches on TVmaze and TVmaze has stills for its episodes
- **THEN** the episodes get their titles and overviews, and no episode image is downloaded

#### Scenario: Unreadable video
- **WHEN** FFmpeg cannot read an episode's file
- **THEN** the episode's picture is the show's backdrop, and FFmpeg is not run again for that file

#### Scenario: Season colours
- **WHEN** a season has colours from its poster
- **THEN** its episodes list the same colours

### Requirement: An artist's match names the artist
Automatic matching of an artist SHALL only accept a MusicBrainz artist whose name, sort name or one of its aliases the tagged name gives first, or in another word order, ignoring case, accents and a leading "The". Matching by hand still offers every result.

#### Scenario: A search hit on another name
- **WHEN** artist "Pink" is matched and MusicBrainz's best hit is Pink Floyd
- **THEN** Pink Floyd is not taken

#### Scenario: A placeholder name
- **WHEN** artist "Artista desconhecido" is matched
- **THEN** no artist named otherwise is taken

#### Scenario: A guest in the tag
- **WHEN** artist "Pentatonix & Lang Lang" is matched
- **THEN** Pentatonix is taken

### Requirement: Titles an NFO locks
A title whose NFO has `<lockdata>true</lockdata>` and no provider id SHALL NOT be searched for with a provider, SHALL keep the NFO's info through "Replace all info", and SHALL NOT be listed in Matches. When an admin edits a title whose NFO Lithium wrote for an import by hand, the NFO SHALL follow.

#### Scenario: Another film has the same name
- **WHEN** a documentary described by hand has the title and year of a film on TMDB
- **THEN** it stays the documentary, also in a new server that reads the same folder

#### Scenario: Edited later
- **WHEN** an admin changes its title in the app
- **THEN** its NFO has the new title
