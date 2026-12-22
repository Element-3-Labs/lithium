# monitoring Specification

## Purpose
TBD - created by archiving change add-monitoring. Update Purpose after archive.

## Requirements

### Requirement: Wanted movies and shows
Admins SHALL search TMDB (movies) or TVmaze (shows) through `GET /api/v1/discover/search` and add a result to a library's wanted list. Adding the same title twice SHALL respond `409`. Adding a movie without a TMDB key SHALL respond `400`. Removing a wanted entry SHALL never delete files or downloads.

#### Scenario: Add a show
- **WHEN** an admin adds a show found on TVmaze to a TV library
- **THEN** it is listed as wanted, with its seasons and episodes

### Requirement: Episode monitoring
A wanted show SHALL monitor all episodes, future episodes only, only the episodes checked (`some`), or none, and each episode SHALL be toggleable. Episode lists SHALL be refreshed at least daily, and new episodes SHALL be monitored unless monitoring is `none` or `some`. Checking an episode of a show set to `none` SHALL set the show to `some`, so that the episode is searched for.

#### Scenario: Future only
- **WHEN** a show is added with "future episodes"
- **THEN** its existing episodes are not monitored, and an episode announced later is

#### Scenario: One episode of a show set to none
- **WHEN** an admin checks one episode of a show whose monitoring is `none`
- **THEN** the show reads "Only those checked", that episode is searched for, and no other is

### Requirement: Wanted status
Each wanted movie and episode SHALL report `missing`, `downloading`, `available` or `upgradable`. The status SHALL come from:
- the library item with the same provider id;
- the quality of its file compared to the profile's cutoff;
- linked downloads that have not failed and are not yet imported.

A target whose status is `downloading` SHALL also say where its download is, as a stage: `queued` (waiting for a slot or its first peers), `downloading` (with its progress), `paused`, `stalled` (no peer for 30 minutes or more), `importing` (finished, being added to its library) or `import_failed` (finished, adding it failed, with the error), with the library it goes to. A show's entry SHALL carry one aired, monitored episode's download, a failed import first. The Wanted pages SHALL show these in words, never "Downloading" for a finished download, and a failed import SHALL show its error with a way to try again.

#### Scenario: Below cutoff
- **WHEN** the library has the movie in 720p and the profile's cutoff is 1080p
- **THEN** the movie is `upgradable`

#### Scenario: Imported
- **WHEN** a linked download finished and was imported
- **THEN** the target's status comes from the library file, no longer from the download

#### Scenario: Finished, not yet imported
- **WHEN** a linked download finished and its import hasn't run yet
- **THEN** the movie stays `downloading`, its stage is `importing`, and its tile reads "Downloaded, adding to" its library

#### Scenario: Import failed
- **WHEN** a linked download finished and its import failed
- **THEN** the movie stays `downloading` (it isn't grabbed again), its stage is `import_failed` with the error, its tile reads "Couldn’t add to" its library, and its page shows the error with Try again

### Requirement: Automatic search and grab
Lithium SHALL search for wanted targets:
- when they are added, unless the admin turns it off;
- on demand;
- every 15 minutes from indexers' recent-release feeds.

It SHALL grab the highest-scoring accepted torrent release whose title matches the target. It SHALL never grab a release that is in Downloads, whose download finished, or that was replaced with Find another release, and never search a target that has an active download. A release whose download was removed by hand before it finished SHALL be grabbable again. Season packs SHALL be grabbed only when every aired, monitored episode of the season is missing.

#### Scenario: Grab on add
- **WHEN** a movie is added and an indexer has an accepted release for it
- **THEN** a download linked to the movie starts

#### Scenario: Rejected releases only
- **WHEN** every found release is rejected by the profile
- **THEN** nothing is grabbed and the movie stays `missing`

#### Scenario: Removed before it finished
- **WHEN** the owner removes a wanted title's download before it finished and searches again
- **THEN** the same release can be grabbed again

#### Scenario: Finished or replaced
- **WHEN** a release's download finished, or was replaced with Find another release, and the title is searched again
- **THEN** that release is not grabbed

### Requirement: Manual search
Admins SHALL list the releases for a movie or an episode with each decision and its reasons, and grab any of them. The download SHALL be linked to that target.

#### Scenario: Grab a rejected release by hand
- **WHEN** an admin grabs a release that the profile rejected
- **THEN** the download starts, linked to the episode

### Requirement: Movie release dates
Wanted movies SHALL carry their cinema, digital and physical release dates from TMDB, for the metadata language's region or else the earliest anywhere, refreshed at least daily.

#### Scenario: Digital date announced
- **WHEN** TMDB adds a digital release date for a wanted movie
- **THEN** the wanted movie shows it after the next refresh

### Requirement: Moving a wanted title to another library
`PATCH /api/v1/wanted/{id}` SHALL accept `library_id`, for a library of the matching kind. Later imports SHALL go to that library, and files already imported SHALL stay where they are.

#### Scenario: Change the library
- **WHEN** an admin moves a wanted show to another shows library
- **THEN** the next imported episode goes to the new library, and earlier episodes are not moved

### Requirement: Wanted albums
Admins SHALL search MusicBrainz albums (release groups) through `GET /api/v1/discover/search?kind=album`. Each result includes its artist. An album SHALL be addable to a music library's wanted list, and adding it to another kind of library SHALL respond `400`. An album is monitored `all` or `none`.

An album's status SHALL be `available` once a library album is matched to the same MusicBrainz release group, and `downloading` while a linked download is not imported.

Lithium SHALL search for monitored albums on add, on demand and from recent-release feeds. A release SHALL count only when its title starts with the artist and contains the album title.

#### Scenario: Add an album
- **WHEN** an admin adds "1000 Forms of Fear" by Sia to a music library
- **THEN** it is listed under Music as wanted, and the indexers are searched for "Sia" and "1000 Forms of Fear" in the audio category

#### Scenario: Another artist's album
- **WHEN** a release "Other Artist - 1000 Forms of Fear [FLAC]" is found
- **THEN** it is not grabbed for Sia's album

### Requirement: Wanted music by artist
Wanted › Music SHALL show one tile per artist: each artist of the wanted albums (named as the album credits them, ignoring case) and each monitored artist, by name. A tile SHALL show the artist's picture (the library artist's when they are in the music library, else their newest wanted album's cover), their name, and how many albums are wanted, or for a monitored artist with none, whether every album or only new ones join. Opening a tile SHALL show that artist's wanted albums, whether they're monitored with a way to stop it, and a way back to all artists. The artist's name SHALL link to their library page when they're in the library.

`WantedEntry` (albums) SHALL carry `artist_item_id` and `artist_poster_url`, and `MonitoredArtist` `item_id` and `poster_url`: the library artist in the same library, by MusicBrainz id, else by name ignoring case.

#### Scenario: Albums by an artist of the library
- **WHEN** "Homework" by Daft Punk is wanted and Daft Punk is in the music library
- **THEN** Wanted › Music shows a Daft Punk tile with the library's picture and "1 album wanted", and opening it lists Homework, with Daft Punk linking to their page

#### Scenario: A monitored artist with no albums yet
- **WHEN** Justice is monitored for new albums and none is wanted
- **THEN** a Justice tile says "New albums", and opening it offers Stop monitoring; once stopped, the tile goes

### Requirement: Library indexers
Every library, folder or streaming, MAY choose the indexers it downloads from (`indexer_ids`: a list of indexer ids, or null for every indexer, the default). Unknown ids SHALL be rejected with 400.

Searches for a wanted title, automatic or on demand, SHALL query only its library's indexers, and among them only those used for the title's media type.

#### Scenario: Library limited to one indexer
- **WHEN** a movie library chooses indexer A only, and one of its wanted movies is searched
- **THEN** only A is queried, even though B is enabled

#### Scenario: Both settings
- **WHEN** a music library chooses indexers A and B, and A is used for movies and shows only
- **THEN** searches for its albums query only B

#### Scenario: Default
- **WHEN** a library has no indexer list
- **THEN** its searches use every enabled indexer used for its media type

### Requirement: Scores on a wanted title
A wanted movie or show's page SHALL show its scores under its title, as a Discover title page does: TMDB's, then IMDb, Rotten Tomatoes and Metacritic from the server's OMDb key (`GET /api/v1/scores`, by the title's IMDb id). Without an OMDb key it SHALL show TMDB's alone, with no prompt; with no score at all it SHALL show nothing. Wanted albums SHALL show no scores.

#### Scenario: A wanted movie with every source
- **WHEN** an admin opens a wanted movie that TMDB and OMDb both score
- **THEN** its page shows TMDB, IMDb, Rotten Tomatoes and Metacritic chips under the title

#### Scenario: No OMDb key
- **WHEN** the server has no OMDb key
- **THEN** the wanted movie shows its TMDB score alone

### Requirement: Wait for a better release
When a profile sets hours to wait and the best accepted release for a target is below the cutoff, automatic searches SHALL grab nothing until that many hours after the first such release appeared. A release at the cutoff SHALL be grabbed at once, and a person's Search now SHALL never wait. The releases list SHALL say how long is left.

#### Scenario: Waiting, then grabbed
- **WHEN** the profile waits 2 hours and only a 720p release below the cutoff is found
- **THEN** the automatic search grabs nothing, and a search after the 2 hours grabs it

#### Scenario: Search now
- **WHEN** a person presses Search now during the wait
- **THEN** the best accepted release is grabbed

### Requirement: Filtering Wanted
The Wanted page SHALL have a search field above its list that filters it as the person types, ignoring case and accents: movies and shows by title, albums by title or artist, and on Music the artist tiles by the artist's name or the title of one of their wanted albums (an artist's page lists only the matching albums when their name doesn't match). The text SHALL be kept in the address (`q`), stay when switching between Movies, Shows and Music, and be cleared by the field's clear button or Escape. When nothing matches, the page SHALL say "Nothing wanted matches “…”." and offer to clear the search. The field SHALL be reachable with a D-pad.

#### Scenario: Finding a movie
- **WHEN** Heat and The Matrix are wanted and the person types "mat" in the Wanted search
- **THEN** only The Matrix is listed, and the address has `q=mat`

#### Scenario: An artist through one of their albums
- **WHEN** "Homework" by Daft Punk is wanted and the person types "homework" on Music
- **THEN** the Daft Punk tile is listed

#### Scenario: Nothing matches
- **WHEN** the person types "zzz"
- **THEN** the page says "Nothing wanted matches “zzz”." with Clear search, which brings the whole list back
