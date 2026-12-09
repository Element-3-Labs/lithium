# jellyfin-api Specification

## Purpose
TBD - created by archiving change jellyfin-api. Update Purpose after archive.

## Requirements

### Requirement: Signing in with the music app password
Jellyfin music apps SHALL sign in with the person's username and their music app password (the one Subsonic apps use), never the account password, and only for local accounts. A sign-in SHALL return a random access token, stored hashed, that later calls send in the `Authorization`/`X-Emby-Authorization` header (`MediaBrowser … Token="…"`), the `X-Emby-Token`/`X-MediaBrowser-Token` header or the `api_key` query. Failed sign-ins SHALL be throttled on their own count. Making a new music app password or turning it off SHALL revoke every token; logging out SHALL revoke that token.

#### Scenario: A wrong password
- **WHEN** an app signs in with a wrong password
- **THEN** it gets 401, and after ten failures even the right password waits

#### Scenario: The password remade
- **WHEN** a person makes a new music app password
- **THEN** calls with tokens from the old one get 401

#### Scenario: Public server info
- **WHEN** an app asks `/System/Info/Public` before signing in
- **THEN** it learns the server name, id and a Jellyfin version

### Requirement: Browsing music
A signed-in app SHALL see the person's music libraries as views and their artists, albums, tracks, genres and playlists, with Jellyfin's paging, sorting, search, favorites filter and parent, artist, album and genre filters, with the same visibility as Lithium (library access). Video libraries SHALL never show. Ids SHALL be GUIDs that encode Lithium's ids, accepted with or without dashes.

#### Scenario: An album's tracks
- **WHEN** an app lists `Audio` items with `ParentId` an album
- **THEN** it gets the album's tracks in disc and track order, with their run time, artist, album and media source

#### Scenario: A person without the library
- **WHEN** a person without access to a music library browses
- **THEN** none of its music shows, and its items are not found

### Requirement: Playing and downloading
Apps SHALL stream a track's original file with ranges and HEAD, or a conversion (MP3, Opus or AAC) when the containers they accept don't include the file's or its bitrate is over their limit; downloads SHALL follow the person's and the library's download rights. Covers and lyrics SHALL come from Lithium's.

#### Scenario: A range
- **WHEN** an app asks a track's first ten bytes
- **THEN** it gets 206 and those bytes

#### Scenario: A container the app can't play
- **WHEN** an app that accepts only MP3 streams a FLAC track
- **THEN** it gets MP3 audio

### Requirement: The person's music data
Playback reports SHALL record progress, a play reported stopped past 90% SHALL count (and scrobble), and a started one SHALL be "now playing". Favorites SHALL be Lithium's Favorites (and loved tracks). Playlists SHALL be created and edited through Lithium's playlists, with their roles. Instant mixes SHALL come from the radios.

#### Scenario: A play to the end
- **WHEN** an app reports a track playing, then stopped at its end
- **THEN** the track's play count goes up by one

#### Scenario: A favorite
- **WHEN** an app marks a track favorite, then not
- **THEN** it is in the person's Favorites, then out of them

### Requirement: Calls Lithium doesn't answer
Calls apps make that Lithium doesn't answer SHALL get an empty list when they expect a list, so apps keep working; request logs SHALL never show the query of a Jellyfin call.

#### Scenario: Next up
- **WHEN** an app asks `/Shows/NextUp`
- **THEN** it gets `{"Items":[],"TotalRecordCount":0}`
