## MODIFIED Requirements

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

## ADDED Requirements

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
