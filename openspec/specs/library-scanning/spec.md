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
In a shows library, each video file with an episode marker (`S01E02`, `s1e2`, `1x02`) SHALL become an episode, under its season, under its show. Inside a season folder, a file name that starts with an episode number (`02 - Title`, `E02`, `Episode 2`) SHALL also be an episode of that folder's season. A season folder is `Season N`, `SNN`, `Specials`, or a season word in another language (`Saison`, `Staffel`, `Temporada`, `Stagione`, `Seizoen`, `Sezon`, `Säsong`, `Sæson`, `Sesong`, `Kausi`) followed by a number, alone or after other words ("Le laboratoire de Dexter Saison3"); its season is the number at its end.

The show title SHALL come from the show folder when the file is in a season folder: the folder above it. Otherwise it SHALL come from the folder the file is in when the text before the marker is empty or names that folder (with or without a year), and from the text before the marker in any other case.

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

#### Scenario: Files of one show named two ways
- **WHEN** `Bluey/Season 1/Bluey.S01.E01.mp4` and `Bluey/Season 3/Bluey.2018.S03E01.mkv` are scanned
- **THEN** both are episodes of one show "Bluey"

#### Scenario: A season folder named after the show
- **WHEN** `Dexter/Dexter Saison1/1x01 - Pilote.avi` and `Dexter/Dexter Saison3/3x01 - Nickel Chrome.avi` are scanned
- **THEN** both are episodes of one show "Dexter", in seasons 1 and 3

#### Scenario: Several shows in one folder
- **WHEN** `Misc/Fargo.S01E01.mkv` is scanned
- **THEN** it is an episode of "Fargo"

### Requirement: Music
In a music library each audio file SHALL become a track under its album under its artist. Artist (album artist preferred), album, track title, track number and year SHALL come from the file's tags when present, falling back to the folder structure `Artist/Album/NN - Title`.

Two artist names SHALL be the same artist when they differ only by case, punctuation, accents, a leading "The", or a featured artist after "feat.", "ft." or "featuring".

#### Scenario: Tagged file
- **WHEN** a FLAC file tagged album artist "Daft Punk", album "Discovery", track 1 "One More Time" is scanned
- **THEN** artist "Daft Punk", album "Discovery" and track 1 "One More Time" are indexed

#### Scenario: Untagged file
- **WHEN** an untagged file `Air/Moon Safari/02 - Sexy Boy.mp3` is scanned
- **THEN** artist "Air", album "Moon Safari" and track 2 "Sexy Boy" are indexed

#### Scenario: One artist written several ways
- **WHEN** files of "Céline Dion" and "Celine Dion", or of "The Fugees" and "Fugees", or of "Jessie J ft. Brandy" and "Jessie J" are scanned
- **THEN** each pair is one artist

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
If a library folder is missing, unreadable, or doesn't answer within 5 seconds when a scan runs (e.g. an unmounted or hung share), the scan SHALL:
- keep every indexed file under that folder;
- record the scan error "Offline: can't reach <folder>";
- still scan the library's other folders.

An offline folder SHALL be tried again after a minute, then after waits doubling up to an hour; an admin's scan request SHALL try it at once. At most one file-system call SHALL be in flight per folder, so a hung share never ties up more than one thread.

#### Scenario: Share unmounted
- **WHEN** a library folder on a network share is unmounted and the library is rescanned
- **THEN** none of its items are removed and the library's last scan error names the folder

### Requirement: When scans run
A library SHALL be scanned only when:
- something changes on disk: within about 10 seconds after files change in a watched local folder, or a share reports a change. Only the changed folders SHALL be listed again;
- a download finishes and its files are in the library's folder: only those folders;
- an admin asks (`POST /api/v1/libraries/{id}/scan`, `202`): a deep scan;
- the webhook is called;
- a library is created or its folders change;
- at server start, only for libraries never scanned.

Nothing SHALL scan on a timer by default. A library MAY have an Advanced "check for changes every" 15, 60, 360 or 1,440 minutes (`check_every_minutes`; null by default). A quick check SHALL then run once that long has passed since the end of its last scan, never while one is running.

When an offline folder answers again, its library SHALL get one quick check.

Only one scan of a library SHALL run at a time; requests during a scan SHALL cause exactly one more scan after it, covering them all.

#### Scenario: New file is picked up
- **WHEN** a new movie file is copied into a library folder while the server runs
- **THEN** the movie appears in the library without any request, and only its folder is listed

#### Scenario: Nothing on a timer
- **WHEN** the server runs for a day with no change in a library that has no interval set
- **THEN** that library is never scanned

#### Scenario: Optional interval
- **WHEN** a library is set to check every 15 minutes and its last scan ended 16 minutes ago
- **THEN** a quick check runs, and no other starts while it runs

#### Scenario: Restart after a recent scan
- **WHEN** the server restarts after its libraries were scanned
- **THEN** none is scanned at startup

### Requirement: Scan events
A deep scan, and a quick or targeted scan once it finds files to add, SHALL publish `library.scan` events:
- state `started`, with the library id;
- while it runs, state `progress`, with the number of media files `found` and the number `processed` so far, at least once after the folders are walked and after each import batch;
- then `finished` (with added, updated, removed and unrecognized counts) or `failed` (with an error message).

A library SHALL report `scanning` only while such a scan runs.

A quick or targeted scan that finds nothing to add SHALL publish no `started` or `progress` event. It SHALL publish `finished` only when it removed or updated files. Library lists SHALL NOT report it as `scanning`.

#### Scenario: Scan completes
- **WHEN** an asked-for scan of a library finishes
- **THEN** connected clients receive a `library.scan` event with state `finished` and the counts

#### Scenario: Large first scan
- **WHEN** a first scan imports 1,201 files
- **THEN** clients receive `progress` events whose `processed` count rises to 1,201 before `finished`

#### Scenario: Quiet routine check
- **WHEN** a quick check of an unchanged library runs
- **THEN** no `library.scan` event is published and the library never shows as scanning

### Requirement: Numeric season folders
In a shows library, a folder named with 1 or 2 digits inside a show folder SHALL be read as that season's folder.

#### Scenario: Season folder "01"
- **WHEN** `Breaking Bad/01/E02 Cat's in the Bag.mkv` is scanned
- **THEN** show "Breaking Bad", season 1 and episode 2 are indexed

#### Scenario: Show named with a number
- **WHEN** `24/S02E01.mkv` is scanned
- **THEN** it is indexed under show "24", season 2

### Requirement: Quick and deep scans
A quick scan SHALL check each known folder's modification time and list only the folders whose time changed, together with new folders. A folder's time SHALL come from its parent's listing, so an unchanged folder is listed only when it holds subfolders. The files and artwork of unchanged folders SHALL be taken as recorded by the previous scan. A quick scan that finds no changed folder SHALL change nothing.

A deep scan SHALL list every folder and check every file, so files edited in place are re-indexed. A folder that can't be read during a quick scan SHALL keep its indexed files.

#### Scenario: File added deep inside
- **WHEN** an episode file is added to an existing season folder and a quick scan runs
- **THEN** the episode is indexed, and only that season folder is listed

#### Scenario: File edited in place
- **WHEN** a file is rewritten without its folder changing and a quick scan runs
- **THEN** nothing is updated until the next deep scan, which re-indexes it

#### Scenario: Unchanged movies folder
- **WHEN** a quick scan runs on a library of 1,000 movie folders, none changed
- **THEN** the library folder is checked once and listed once, and no movie folder is listed

### Requirement: The server answers before scanning
The server SHALL accept requests before it sets up folder watchers, resumes file moves or resumes downloads; those SHALL run in the background, and their failures SHALL be logged without stopping the server.

#### Scenario: Slow share at startup
- **WHEN** the server starts while a library's share doesn't answer
- **THEN** the server answers requests immediately, and that library reports its folder offline

### Requirement: Share folders are scanned over the network
A library folder on a network share SHALL be scanned through the server's own connection to the share, with the same rules as a local folder:
- quick and deep scans;
- folder dates recorded so a quick scan only lists changed folders;
- unavailable folders are never emptied, and offline folders are retried.

Files, artwork, info files and subtitles next to the media SHALL be recognized the same way.

When the share supports change notifications, changes made through SMB SHALL reach the library within about 10 seconds, listing only the changed folders. Notifications that stop or are refused SHALL be tried again with growing waits; a share whose NAS doesn't report changes made on it MAY use the library's optional check interval.

A share walk SHALL have no overall time limit; each SMB call SHALL keep its own deadlines. A walk SHALL never keep running after its scan gave up on it.

#### Scenario: Album copied onto the share from a laptop
- **WHEN** someone copies an album into a music share folder from another computer
- **THEN** the album appears in the library within about 10 seconds

#### Scenario: Change made on the NAS itself
- **WHEN** a file is added to the share by a program running on the NAS, and no notification arrives
- **THEN** the file appears in the library at the next optional check, or when the webhook or Scan now is used

### Requirement: Scan webhook
An admin SHALL be able to create a scan webhook for the server: `POST /api/v1/settings/scan-hook` returns a new token, shown only then, revoking any earlier one. `DELETE` turns it off, and `GET` tells whether one exists. Only the token's SHA-256 SHALL be stored.

`POST /api/v1/hooks/scan` SHALL need no session. It takes the token as `Authorization: Bearer <token>` or `?token=`, and optionally:
- `path`: a folder or file inside a library folder, local or `smb://…`. Only that folder SHALL be listed again;
- `library`: that library SHALL get a quick check.

With neither, every library SHALL get a quick check.

It SHALL answer:
- `202` once queued;
- `401` for a missing or wrong token;
- `404` for an unknown library, or a path outside every library folder or containing `..`, without telling what exists;
- `429` past 60 calls a minute.

#### Scenario: Sonarr imports an episode
- **WHEN** the webhook is called with a path inside the shows library
- **THEN** it answers 202 and only that folder is listed again

#### Scenario: Path outside the libraries
- **WHEN** the webhook is called with `path=/media/Shows/../../etc`
- **THEN** it answers 404 and nothing is scanned

### Requirement: Duplicates merge
Each scan of a shows or music library SHALL merge the shows, or the artists, that the rules above now make one, and the artists matched to the same MusicBrainz artist whose tag names that artist first ("Pentatonix & Lang Lang") or in another word order ("Ronson, Mark"). The kept row SHALL be the matched one, then the one with the most files, then the oldest; it keeps its metadata and the earliest added date. The merged row's seasons, episodes and albums SHALL join the kept row's (merged with the same season, episode or album when it has one), and its files, watch state (watched on either, plays added up, the latest position), ratings, playlist and collection entries, plays and downloads SHALL move to it. An artist matched to an artist its tag doesn't name first SHALL stay apart.

#### Scenario: A show scanned before as two
- **WHEN** a library holds "Bluey" (seasons 1 and 2) and "Bluey 2018" (season 3, one episode watched) from the same folder, and it is scanned
- **THEN** it lists one "Bluey" with seasons 1, 2 and 3, and that episode is still watched

#### Scenario: An artist tagged with a guest
- **WHEN** artists "Pentatonix" and "Pentatonix & Lang Lang" are both matched to Pentatonix, and the library is scanned
- **THEN** one Pentatonix holds the albums of both

#### Scenario: A wrong match stays apart
- **WHEN** artist "Pink" was matched to Pink Floyd, next to the real Pink Floyd
- **THEN** both stay, so the wrong match can be fixed
