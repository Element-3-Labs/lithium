# Spec Delta

## ADDED Requirements

### Requirement: Find another release
`POST /api/v1/downloads/{id}/replace` (admins) SHALL remove a download grabbed for a wanted title, with its files, and search that title again at once. The removed release SHALL never be grabbed again for it. A download with no wanted title SHALL be refused with 400.

#### Scenario: Stalled grab replaced
- **WHEN** an admin replaces a stalled download grabbed for The Matrix, and an indexer offers another acceptable release
- **THEN** the download and its files are gone, and the other release is grabbed

#### Scenario: Added by hand
- **WHEN** an admin replaces a download added from a magnet link
- **THEN** the request fails with 400 and nothing changes

### Requirement: Ask for peers
`POST /api/v1/downloads/{id}/announce` SHALL make a running download announce itself to its trackers and the DHT again. A paused, queued or failed download SHALL be refused with 400.

#### Scenario: Paused
- **WHEN** an admin asks for peers for a paused download
- **THEN** the request fails with 400

### Requirement: Start now
`POST /api/v1/downloads/{id}/start-now` SHALL run an unfinished download at once, even when the queue's running limit is reached, without taking a slot from the others. It SHALL stop counting as started now once paused or finished.

#### Scenario: Past the limit
- **WHEN** one download may run at once, one runs and an admin starts a waiting one now
- **THEN** both run

### Requirement: Per-download limits and sharing
`PUT /api/v1/downloads/{id}/limits` SHALL set a download's own download and upload caps in KB/s (0 to 1 000 000; null: none). Its upload cap and its indexer's apply together: the lower wins.

`PUT /api/v1/downloads/{id}/sharing` SHALL set its own sharing goal (ratio 0 to 100, minutes; null for both: its indexer's, else the Downloads settings). `POST /api/v1/downloads/{id}/stop-sharing` SHALL end its sharing now, as a reached goal does. Downloads SHALL list their own caps and goal.

#### Scenario: Own goal first
- **WHEN** a download's indexer shares to ratio 2 and the download's own goal is ratio 1
- **THEN** its goal is ratio 1

#### Scenario: Out of range
- **WHEN** an admin sets an upload cap of -5
- **THEN** the request fails with 400
