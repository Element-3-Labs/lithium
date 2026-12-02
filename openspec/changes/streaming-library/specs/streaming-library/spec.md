## Purpose

A movies or shows library whose titles come from metadata and whose files come from the server's own indexers, played on demand by streaming a release through the embedded torrent engine, so it can be browsed, searched and watched like any other library.

## ADDED Requirements

### Requirement: Catalog
A streaming library SHALL hold titles as ordinary items of its kind — movies, or shows with their seasons and episodes — each with its metadata, artwork, genres, people and age rating, and no media files. Titles SHALL come from:
- **Provider lists**, refreshed once a day: popular, trending (week), top rated, and now playing / upcoming (movies) or airing / on the air (shows), up to 10 pages each, from TMDB when the server has a TMDB key; without one, a shows library SHALL use TVmaze's schedule of the next 7 days and a movies library SHALL take no list titles (it still gets RSS and on-demand titles);
- **The indexers' RSS feeds**, every 15 minutes with monitoring: each release whose parsed name matches a title found by the metadata providers (same normalised title, movies within one year) SHALL add that title;
- **On demand**: `POST /api/v1/libraries/{id}/titles` with a provider and id (`tmdb` for a movie; `tvmaze`, `thetvdb` or `tmdb` for a show), by any person who can see the library, adds that title and checks it at once.

A title SHALL be added once per library (by provider ids). A show's seasons and episodes SHALL come from the metadata providers and SHALL be refreshed with its metadata, adding new episodes as they are announced. Each source SHALL be switchable per library (lists on, RSS on, by default).

#### Scenario: Lists fill a new library
- **WHEN** an admin creates a streaming movies library on a server with a TMDB key
- **THEN** within minutes it holds the movies of the provider lists, each with its poster and overview, waiting for their availability check

#### Scenario: A release on the feed
- **WHEN** an indexer's RSS feed lists `Some.Show.S02E03.1080p.WEB-DL` and a streaming shows library doesn't hold "Some Show"
- **THEN** "Some Show" is added with its seasons and episodes, and checked

#### Scenario: Asked for from Discover
- **WHEN** a person with access to a streaming movies library adds a movie from its Discover page
- **THEN** the movie is in that library and its availability is checked within a minute

### Requirement: Availability
The server SHALL check each title of a streaming library by searching the enabled indexers by its ids (IMDb or TMDB for a movie; TVDB, with season, for a show), within each indexer's search budget (see `indexers`). It SHALL keep, per title (and per episode once played or checked), the best torrent release that the library's quality profile accepts, with at least the profile's minimum seeders (1 when unset): its title, size, quality, seeders, indexer and when it was checked. A show is available when any episode or season release is found.

Checks SHALL run:
- for a new title, within the hour (on-demand titles, at once);
- for an available title, again after 7 days;
- for an unavailable one, again after 1 day, 7 days, then every 30 days.

Only available titles SHALL be visible: everywhere a library's items are listed, searched, counted, shown on Home, in Calendar or checked by `POST /items/present`. An unavailable title SHALL respond `404` like an item the person can't see, except to admins on the library's "Not available" filter, which lists them with their last check. While a title's first check runs, its page SHALL open for anyone who can see the library (showing "Checking sources…"), though it isn't listed yet. The usual library access and age limits SHALL apply.

#### Scenario: Found
- **WHEN** a movie's check finds a 1080p release with 40 seeders that the profile accepts
- **THEN** the movie appears in the library, and its page shows "Streams · 1080p · 40 seeders"

#### Scenario: Not found
- **WHEN** a movie's check finds nothing the profile accepts
- **THEN** the movie is hidden from browsing and search, and checked again a day later

#### Scenario: Kids profile
- **WHEN** a profile limited to age 12 browses a streaming library holding an available movie rated 16
- **THEN** that movie isn't listed, as in any library

### Requirement: Playing a streamed title
`POST /api/v1/items/{id}/playback` SHALL start playing a movie or episode of a streaming library for any person who can see it, with the same request (capabilities, start position, tracks, bitrate cap) and response as `POST /api/v1/files/{id}/playback`. The server SHALL:
- use the title's kept release, or search the indexers again (not limited by the search budget) when it is older than 24 hours or none is kept;
- add it to the torrent engine as a stream download, pick the file — the movie's largest video, or the file whose parsed season and episode match — and fetch only that file (see `torrent-streaming`);
- answer once the file's first pieces can be probed, choosing direct play, remux or transcode as for library files, with external subtitles found as for library files where the release has them;
- publish `item.stream` events with the item id and a state while it starts: `searching`, `connecting` (with peers found), `buffering`, then `playing` or `failed` with a reason.

When a release gives no data within 60 seconds, has no seeders, or has no matching file, the server SHALL try the next accepted release, up to 3, then respond `503` naming the reason. Position, watched state and plays SHALL be kept on the item as for library files. A second person playing the same title SHALL share the same download.

#### Scenario: Press play
- **WHEN** a user with access presses Play on an available streamed movie
- **THEN** the player shows "Finding a source…" then "Connecting to peers…", and playback starts once the first pieces arrive

#### Scenario: Dead release
- **WHEN** the kept release has no peers for 60 seconds and the next accepted release has seeders
- **THEN** the server switches to the next release and playback starts from it

#### Scenario: Resume
- **WHEN** a person stops a streamed movie at 40 minutes and plays it again the next day
- **THEN** it resumes at 40 minutes

#### Scenario: No access
- **WHEN** a user without access to the streaming library asks to play one of its items
- **THEN** the server responds `404`

### Requirement: Stream cache
Downloads started for streaming SHALL be kept in the download folder as a cache: listed under Downloads as "Streaming" (with the title), seeding as the indexer's rules require, and removed with their data once they're neither playing nor seeding for the rules, and either unplayed for 3 days or beyond the cache size (50 GB by default, least recently played first). Both limits SHALL be settable under Advanced in the download settings. A stream that is playing SHALL never be removed.

#### Scenario: Cache full
- **WHEN** the stream cache holds 52 GB with a 50 GB limit and nothing is playing
- **THEN** the least recently played streams whose seeding rules are met are removed until it holds at most 50 GB

### Requirement: Keep a copy
Admins SHALL be able to keep a streamed movie, an episode, or a season from its title page: the server SHALL fetch the whole of what is kept (every episode file of the season), then import it into a chosen folder library of the same kind, as finished downloads are imported (naming, organizing, replacing). The streaming library SHALL keep the title. A title kept into a folder library SHALL show "In <library>" on its streaming page, linking there.

#### Scenario: Keep a movie
- **WHEN** an admin keeps a streamed movie into the "Movies" folder library
- **THEN** the movie downloads in full, is imported into "Movies" with its usual name, and appears there after import

### Requirement: Streaming library in the web UI
- The library dialog SHALL offer, for movies and shows, *Where the titles come from*: "Folders" or "Your indexers (streaming)". The second is shown only when an indexer is enabled; choosing it SHALL hide the folder fields, show the catalog sources (provider lists, RSS feeds) — and, when editing, the quality profile — and, each time a streaming library is created, a notice that streams come from the indexers the admin added, that Lithium ships none, and that they are responsible for what those indexers offer, confirmed before saving.
- Library cards and the library page SHALL say "Streaming" instead of folders and file statistics; admins get the "Not available" filter.
- A streamed title's page SHALL show "Streams" with the kept release's quality and seeders (or "Checking sources…" while its first check runs), Play, and for admins Keep a copy.
- Discover, Search and Calendar SHALL offer "Add to <streaming library>" (in the item menu and on the title page) for a title that isn't in any library the person can see, when a streaming library of its kind is visible to them.
- The player SHALL show the `item.stream` states while starting, and the reason when it fails.
- Everything SHALL work with a D-pad, and no success toasts.

#### Scenario: Notice on creation
- **WHEN** an admin picks "Your indexers (streaming)" while adding a library
- **THEN** the dialog shows the notice, and Save stays disabled until it is confirmed

#### Scenario: Stream from Discover
- **WHEN** a person opens a movie on Discover that no library has, and a streaming movies library is visible to them
- **THEN** the page offers "Add to Stream movies", and once added and found, Play streams it
