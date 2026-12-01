## MODIFIED Requirements

### Requirement: When scans run
A scan SHALL start when a library is created or its folders change, when an admin requests it (`POST /api/v1/libraries/{id}/scan`, `202`), and within about 10 seconds after files change in a watched folder.

Every 5 minutes, starting at server start, Lithium SHALL scan the libraries that are due:
- a **deep** scan for a library never scanned or not deep-scanned for 24 hours;
- a **quick** scan for a library on a network share (whose changes no watcher reports), or one not scanned for an hour.

A restart SHALL NOT rescan libraries that aren't due. An admin's request SHALL be a deep scan.

Only one scan of a library SHALL run at a time; requests during a scan SHALL cause exactly one more scan after it, covering them all.

#### Scenario: New file is picked up
- **WHEN** a new movie file is copied into a library folder while the server runs
- **THEN** the movie appears in the library without any request

#### Scenario: Restart after a recent scan
- **WHEN** the server restarts ten minutes after a local library's deep scan
- **THEN** that library isn't scanned at startup

### Requirement: Unavailable folders are never emptied
If a library folder is missing, unreadable, or doesn't answer within 5 seconds when a scan runs (e.g. an unmounted or hung share), the scan SHALL:
- keep every indexed file under that folder;
- record the scan error "Offline: can't reach <folder>";
- still scan the library's other folders.

An offline folder SHALL be tried again after a minute, then after waits doubling up to an hour; an admin's scan request SHALL try it at once. At most one file-system call SHALL be in flight per folder, so a hung share never ties up more than one thread.

#### Scenario: Share unmounted
- **WHEN** a library folder on a network share is unmounted and the library is rescanned
- **THEN** none of its items are removed and the library's last scan error names the folder

## ADDED Requirements

### Requirement: Quick and deep scans
A quick scan SHALL check each known folder's modification time and list only the folders whose time changed, together with new folders. The files and artwork of unchanged folders SHALL be taken as recorded by the previous scan. A quick scan that finds no changed folder SHALL change nothing.

A deep scan SHALL list every folder and check every file, so files edited in place are re-indexed. A folder that can't be read during a quick scan SHALL keep its indexed files.

#### Scenario: File added deep inside
- **WHEN** an episode file is added to an existing season folder and a quick scan runs
- **THEN** the episode is indexed, and only that season folder is listed

#### Scenario: File edited in place
- **WHEN** a file is rewritten without its folder changing and a quick scan runs
- **THEN** nothing is updated until the next deep scan, which re-indexes it

### Requirement: The server answers before scanning
The server SHALL accept requests before it sets up folder watchers, resumes file moves or resumes downloads; those SHALL run in the background, and their failures SHALL be logged without stopping the server.

#### Scenario: Slow share at startup
- **WHEN** the server starts while a library's share doesn't answer
- **THEN** the server answers requests immediately, and that library reports its folder offline
