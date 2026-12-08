# Spec Delta

## Purpose
Web radio stations kept in a Radio library, filled by owners and admins from a station directory or by hand, and played live by everyone with access.

## ADDED Requirements

### Requirement: Radio libraries
A library SHALL be able to have the kind `radio`. A Radio library SHALL have no folders and no source; scanning it SHALL be refused. Its items SHALL be stations: kind `station`, with a name, a stream URL, and optionally a logo, homepage, country, genres, codec, bitrate and directory id. Stations SHALL be listed by `GET /api/v1/libraries/{id}/items` like other items, with `stream_url`, `homepage` and `country`, and the logo as `poster_url`. Access to a Radio library SHALL follow the same rules as any library.

#### Scenario: Creating a Radio library
- **WHEN** an admin creates a library with kind `radio` and no folders
- **THEN** it is created, holds no stations, and `POST /api/v1/libraries/{id}/scan` is refused

### Requirement: Searching the station directory
`GET /api/v1/radio/search?q=&country=&tag=` SHALL return up to 50 working stations from the station directory (Radio Browser by default; its address is set with `LITHIUM_RADIO_BROWSER_URL`), each with its directory id, name, stream URL, logo, homepage, country, genres, codec and bitrate. Only owners and admins SHALL be able to search. When the directory can't be reached the answer SHALL be 502 "The station directory can't be reached right now".

#### Scenario: Search
- **WHEN** an admin searches "jazz"
- **THEN** the matching stations come back with their stream URL and logo

#### Scenario: A user can't search
- **WHEN** a person with the user role searches
- **THEN** the answer is 403

### Requirement: Adding, editing and removing stations
`POST /api/v1/libraries/{id}/stations` SHALL add a station to a Radio library, either from the directory (`{ directory_id }`, whose details the server reads from the directory) or by hand (`{ name, url, logo_url?, homepage?, genres? }`). Before adding, the server SHALL fetch the stream URL: a `.pls`, `.m3u` or `.m3u8` playlist of streams SHALL be replaced by the first stream in it, and a URL that doesn't answer with audio or a playlist SHALL be refused with 400 "This station can't be reached". A URL that isn't `http` or `https` SHALL be refused. The same station (same directory id, or same stream URL) added twice to a library SHALL be refused with 409. `PATCH /api/v1/stations/{id}` SHALL change a station's name, URL (checked the same way), logo, homepage and genres; `DELETE /api/v1/stations/{id}` SHALL remove it. Only owners and admins SHALL add, edit or remove stations; adding to a library that isn't a Radio library SHALL be refused with 400.

#### Scenario: Adding from the directory
- **WHEN** an admin adds a station found by search
- **THEN** it is in the library with the directory's name, logo and genres

#### Scenario: Adding by hand with a playlist URL
- **WHEN** an admin adds a station whose URL is a `.pls` file listing a stream
- **THEN** the station is kept with the stream's URL

#### Scenario: Unreachable station
- **WHEN** the URL doesn't answer
- **THEN** the answer is 400 "This station can't be reached" and nothing is added

#### Scenario: Users only listen
- **WHEN** a person with the user role and access to the library adds, edits or removes a station
- **THEN** the answer is 403, and they still see and play the stations

### Requirement: Listening to a station
The web app SHALL show a Radio library's stations as square tiles (logo or a radio icon, name, genres, country); choosing a tile SHALL play the station from its own stream URL in the music player, with the library's stations as the queue. While a station plays, the music bar and the full-screen player SHALL show "Live" instead of the time and the scrubber, SHALL offer no seeking (including through the operating system's media controls), SHALL save no progress and SHALL not crossfade. A stream that fails SHALL say "This station can't play right now"; an `http://` station on an `https://` page SHALL say "This station only streams over http, which this page can't play". Owners and admins SHALL see "Add station" on the library page, with a "Search" tab (directory) and an "Enter it yourself" tab, and Edit and Remove on each station, all reachable with a D-pad.

#### Scenario: Playing a station
- **WHEN** a person selects a station
- **THEN** it plays, the music bar shows its name, logo and "Live", and Next plays the library's next station

#### Scenario: Adding a station from the app
- **WHEN** an admin opens Add station, searches, and chooses Add on a result
- **THEN** the station appears in the library and the result shows "Added"
