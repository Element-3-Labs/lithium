# library-scanning Specification

## Purpose
Defines how Lithium turns files in library folders into an index of movies, shows, seasons, episodes, artists, albums, tracks and videos, and keeps that index current without ever losing data because a folder is temporarily unavailable.

## Requirements

### Requirement: Recognized files
A scan SHALL index files with a video extension (`mkv`, `mp4`, `m4v`, `avi`, `mov`, `webm`, `ts`, `m2ts`, `wmv`, `mpg`, `mpeg`) in movies, shows and other libraries, and files with an audio extension (`mp3`, `flac`, `m4a`, `aac`, `ogg`, `opus`, `wav`, `alac`, `wma`) in music libraries, matched case-insensitively. It SHALL skip hidden files and folders (names starting with `.`) and video files whose name contains `sample` and that are smaller than 300 MB.

#### Scenario: Unrelated files are ignored
- **WHEN** a movie folder contains `movie.mkv`, `movie.nfo`, `cover.jpg` and `.DS_Store`
- **THEN** only `movie.mkv` is indexed

### Requirement: Movies
In a movies library each video file SHALL become a movie with a title and, when present, a year, parsed from the file name, or from the parent folder name when the file name has no year. Separators (`.`, `_`) SHALL become spaces, and release tags after the year (resolution, source, codec, group) SHALL be dropped. Files resolving to the same title and year SHALL be two files of one movie.

#### Scenario: Scene-style name
- **WHEN** the file `The.Matrix.1999.1080p.BluRay.x264-GROUP.mkv` is scanned
- **THEN** a movie "The Matrix" (1999) is indexed

#### Scenario: Year from folder
- **WHEN** the file `Inception (2010)/movie.mkv` is scanned
- **THEN** a movie "Inception" (2010) is indexed

#### Scenario: Two versions
- **WHEN** `Up (2009)/Up (2009) 1080p.mkv` and `Up (2009)/Up (2009) 2160p.mkv` are scanned
- **THEN** one movie "Up" (2009) is indexed with two files

### Requirement: TV shows
In a shows library, each video file with an episode marker (`S01E02`, `s1e2`, `1x02`) SHALL become an episode, under its season, under its show. Inside a season folder (`Season N`, `SNN`, `Specials`), a file name that starts with an episode number (`02 - Title`, `E02`, `Episode 2`) SHALL also be an episode of that folder's season.

The show title SHALL come from the text before the marker. When that is empty, it SHALL come from the show folder: the folder above a season folder, or else the parent folder.

A `Specials` folder or an `S00` marker SHALL map to season 0. For multi-episode files (`S01E01E02`), the first episode number SHALL be used. Other video files SHALL be skipped and counted as unrecognized.

#### Scenario: Episode in a season folder
- **WHEN** `Breaking Bad/Season 1/Breaking Bad - S01E03 - ...And the Bag's in the River.mkv` is scanned
- **THEN** show "Breaking Bad", season 1 and episode 3 are indexed

#### Scenario: Marker without a title
- **WHEN** `The Office (US)/Season 2/S02E01.mkv` is scanned
- **THEN** the episode is indexed under show "The Office (US)", season 2

#### Scenario: Number only, in a season folder
- **WHEN** `Breaking Bad/season 01/02 - Cat's in the Bag.mkv` is scanned
- **THEN** show "Breaking Bad", season 1 and episode 2 are indexed

#### Scenario: Number only, outside a season folder
- **WHEN** `Loose/02 - Title.mkv` is scanned
- **THEN** it is skipped as unrecognized

### Requirement: Music
In a music library each audio file SHALL become a track under its album under its artist. Artist (album artist preferred), album, track title, track number and year SHALL come from the file's tags when present, falling back to the folder structure `Artist/Album/NN - Title`.

#### Scenario: Tagged file
- **WHEN** a FLAC file tagged album artist "Daft Punk", album "Discovery", track 1 "One More Time" is scanned
- **THEN** artist "Daft Punk", album "Discovery" and track 1 "One More Time" are indexed

#### Scenario: Untagged file
- **WHEN** an untagged file `Air/Moon Safari/02 - Sexy Boy.mp3` is scanned
- **THEN** artist "Air", album "Moon Safari" and track 2 "Sexy Boy" are indexed

### Requirement: Other videos
In an other-videos library each video file SHALL become a video titled with its cleaned file name.

#### Scenario: Home video
- **WHEN** `Holidays/2019_beach_day.mp4` is scanned
- **THEN** a video titled "2019 beach day" is indexed

### Requirement: Incremental scans
A scan SHALL add new files, re-index files whose size or modification time changed, remove files that no longer exist, and remove items left with no files and no children. Files that did not change SHALL NOT be re-read. Repeating a scan with no changes on disk SHALL report zero additions, updates and removals.

#### Scenario: File deleted
- **WHEN** an episode file is deleted and the library is rescanned
- **THEN** the episode disappears, and its season and show disappear if they have no other episodes

#### Scenario: Nothing changed
- **WHEN** a library is scanned twice with no change on disk
- **THEN** the second scan reports 0 added, 0 updated, 0 removed

### Requirement: Unavailable folders are never emptied
If a library folder is missing or unreadable when a scan runs (e.g. an unmounted share), the scan SHALL keep every indexed file under that folder, SHALL record a scan error naming the folder, and SHALL still scan the library's other folders.

#### Scenario: Share unmounted
- **WHEN** a library folder on a network share is unmounted and the library is rescanned
- **THEN** none of its items are removed and the library's last scan error names the folder

### Requirement: When scans run
A scan SHALL start when a library is created or its folders change, when an admin requests it (`POST /api/v1/libraries/{id}/scan`, `202`), within about 10 seconds after files change in a watched folder, and at least every hour. Only one scan of a library SHALL run at a time; a request during a scan SHALL cause exactly one more scan after it.

#### Scenario: New file is picked up
- **WHEN** a new movie file is copied into a library folder while the server runs
- **THEN** the movie appears in the library without any request

### Requirement: Scan events
The server SHALL publish `library.scan` events with the library id and state `started`; then, while the scan runs, state `progress` with the number of media files `found` and the number `processed` so far, at least once after the folders are walked and after each import batch; then `finished` (with added, updated, removed and unrecognized counts) or `failed` (with an error message).

#### Scenario: Scan completes
- **WHEN** a scan of a library finishes
- **THEN** connected clients receive a `library.scan` event with state `finished` and the counts

#### Scenario: Large first scan
- **WHEN** a first scan imports 1,201 files
- **THEN** clients receive `progress` events whose `processed` count rises to 1,201 before `finished`

### Requirement: Numeric season folders
In a shows library, a folder named with 1 or 2 digits inside a show folder SHALL be read as that season's folder.

#### Scenario: Season folder "01"
- **WHEN** `Breaking Bad/01/E02 Cat's in the Bag.mkv` is scanned
- **THEN** show "Breaking Bad", season 1 and episode 2 are indexed

#### Scenario: Show named with a number
- **WHEN** `24/S02E01.mkv` is scanned
- **THEN** it is indexed under show "24", season 2
