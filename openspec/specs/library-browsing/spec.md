# library-browsing Specification

## Purpose
Lets clients browse what a library contains: top-level items with search and paging, an item's details and files, and its children (seasons, episodes, albums, tracks).

## Requirements

### Requirement: Library contents
`GET /api/v1/libraries/{id}/items` SHALL return the library's top-level items (movies, shows, artists or videos). It SHALL accept:
- `q`: case-insensitive title search;
- `limit` (default 100, at most 500) and `offset`;
- `sort`, which sets the order:
  - `title` (the default), ignoring a leading "The", "A" or "An" and letter case;
  - `added`, a show by its newest episode;
  - `year`;
  - `rating`, the best score as a share of its scale;
  - `played`, the caller's latest play of the item or of any episode or track in it;
- `order` (`asc` or `desc`; `title` defaults to ascending and the others to descending);
- `unwatched=true`: only titles the caller hasn't finished. For a show or artist, at least one episode or track is unwatched;
- `genre`: only titles with that genre.

Titles missing the sorted value (no year, no rating, never played) SHALL come last in either order. Ties SHALL be ordered by title, so pages never overlap. The response SHALL be the page with the total count after filters. `GET /api/v1/libraries/{id}/genres` SHALL list the library's genres with how many titles have each, most used first. `GET /api/v1/libraries/{id}/items/index`, with the same search, sort, order and filters, SHALL list the groups of the listing in display order, each with its label, the position of its first title and its size:
- `title`: `#` or a letter `A`–`Z` (first character, articles ignored);
- `year`: the decade, or `Unknown`;
- `rating`: the whole score out of 10, or `Unrated`;
- `added`: the year added;
- `played`: the year last played, or `Never`.

#### Scenario: Search
- **WHEN** a client lists items with `q=matrix`
- **THEN** only items whose title contains "matrix" in any letter case are returned, with the matching total

#### Scenario: Best rated first
- **WHEN** a client lists a library with `sort=rating`
- **THEN** the highest-rated titles come first and titles without a rating come last

#### Scenario: Unwatched in one genre
- **WHEN** a client lists with `unwatched=true&genre=Drama`
- **THEN** only dramas the caller hasn't finished are returned, with their total

#### Scenario: Sort ignores articles
- **WHEN** a library has "The Matrix", "Alien" and "Zodiac"
- **THEN** the order is "Alien", "The Matrix", "Zodiac"

#### Scenario: Where M starts
- **WHEN** a client asks for the index of a library sorted by title
- **THEN** the "M" group's position is the position of the first title starting with M in the listing

### Requirement: Item details
`GET /api/v1/items/{id}` SHALL return the item's id, library id, parent id, kind, title, year, index number (season, episode or track number), date added, number of children and its files (id, file name, size). It SHALL also return the item's metadata: overview, genres, air date, external ids, metadata status, and the URLs of its poster and backdrop images when they exist. Item lists SHALL include the same metadata fields except files. `GET /api/v1/items/{id}/children` SHALL return its direct children ordered by index number, then title. Items in libraries the user cannot see SHALL respond `404`.

#### Scenario: Show with seasons
- **WHEN** a client requests the children of a show
- **THEN** it receives the show's seasons ordered by season number

#### Scenario: Server paths stay private
- **WHEN** a user reads a movie item
- **THEN** each file shows its file name and size but not its full path on the server

#### Scenario: Matched movie
- **WHEN** a client reads a matched movie
- **THEN** the response includes its overview, genres, external ids, `metadata_status` `matched` and a poster URL

### Requirement: Item details in responses
Item responses SHALL include `runtime`, `tagline`, `studios` and `scores` (empty when unknown). Item details SHALL also include `credits`. An album's or a song's item SHALL include `artist_name`, its artist's name, wherever it's listed, and the apps SHALL show it in the album's tile caption with its year ("Artist · Year"), except on its artist's own page.

#### Scenario: Show page data
- **WHEN** a client gets a matched show
- **THEN** the response has its TVmaze score, network and cast

#### Scenario: An album names its artist
- **WHEN** Home's Recently added lists Muse's album "Origin of Symmetry" (2001)
- **THEN** its item has `artist_name` "Muse" and its tile reads "Muse · 2001"

### Requirement: Search across libraries
`GET /api/v1/search?q=` SHALL return the top-level items (movies, shows, artists, other videos) whose title contains `q` (case-insensitive), from every library the user may see. Kids-profile age limits apply. Titles that start with `q` SHALL come first, then by sort title. `limit` SHALL default to 40, with at most 100, and `offset` (default 0) SHALL skip that many results for the next page. An empty query SHALL return an empty list.

With `kind` (an item kind such as `movie`, `album` or `track`), it SHALL return only items of that kind, at any level: albums and tracks are then found by their own titles. With `year_from` and/or `year_to`, it SHALL return only items whose year is within the bounds (inclusive); items without a year SHALL be left out. `year_from` greater than `year_to` SHALL be refused with 400.

#### Scenario: Two libraries
- **WHEN** "Big Buck Bunny" is in one movie library and "The Bunny Returns" in another, and the owner searches "bunny"
- **THEN** both are returned

#### Scenario: Libraries not granted
- **WHEN** a user who was given only the second library searches "bunny"
- **THEN** only "The Bunny Returns" is returned

#### Scenario: The next page
- **WHEN** the owner searches "bunny" with `limit=2`, then with `limit=2&offset=2`
- **THEN** the second page continues the first, without repeating a title

#### Scenario: Songs by kind
- **WHEN** the owner searches "digital" with `kind=track`, and an album has the track "Digital Love"
- **THEN** the track is returned, with its album as parent; without `kind`, it is not

#### Scenario: A decade
- **WHEN** the owner searches "bunny" with `year_from=2000&year_to=2009`
- **THEN** only titles from 2000 to 2009 are returned

#### Scenario: Bounds the wrong way round
- **WHEN** the owner searches with `year_from=2010&year_to=2000`
- **THEN** the server answers 400

### Requirement: Lookup by provider id
`GET /api/v1/items/lookup` with any of `tmdb`, `imdb`, `thetvdb`, `tvmaze`, `musicbrainz`, and optionally `kind`, SHALL return the items the user may see that carry any of the given ids. Apps use it to find the same title on each server. Without any id, it SHALL return an empty list.

#### Scenario: Same film elsewhere
- **WHEN** an app asks a server for `imdb=tt1254207`
- **THEN** that server's copies of the film are returned, with the user's progress on each

### Requirement: File length in item responses
Item responses SHALL include, from the item's newest file as probed:
- `length`: its length in seconds;
- `audio_codec`: the codec of its first audio stream (`mp3`, `flac`, `aac`…);
- `bitrate`: its overall bitrate in bits per second.

Each SHALL be `null` when the item has no file, the file isn't probed yet, or the probe doesn't have it.

#### Scenario: Track list
- **WHEN** a client lists an album's children
- **THEN** each track carries its file's length, audio codec and bitrate, without a request per track

#### Scenario: Unknown bitrate
- **WHEN** a track's probe has no bitrate
- **THEN** its `bitrate` is `null`

### Requirement: Playable items
`GET /api/v1/items/{id}/playable` SHALL return the songs and videos an item holds, visible to the caller:
- an artist's, album by album (by year), each album's in track order;
- an album's, in order;
- a song or a video, itself.

`GET /api/v1/libraries/{id}/playable` SHALL return a library's: songs by artist, album and track, videos by title. Both SHALL take `shuffle=true` for a random order across everything, return at most 1000, and include each song's album and artist (names and ids). An item or library the caller can't see SHALL answer `404`.

#### Scenario: An artist's songs
- **WHEN** a person asks for an artist's playable items
- **THEN** they get the songs of the earliest album first, in track order, then the next album's
