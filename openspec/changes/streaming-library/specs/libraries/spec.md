## MODIFIED Requirements

### Requirement: Library management
Admins (owner or admin role) SHALL create, read, update and delete libraries through `/api/v1/libraries`. A library SHALL have a name (1 to 100 characters), a kind (`movies`, `shows`, `music` or `other`, fixed after creation) and a source, fixed after creation: `folders` (the default) with one or more folders, or `indexers` — a streaming library (see `streaming-library`), allowed only for the kinds `movies` and `shows`, only while at least one indexer is enabled, and with no folders (a request giving folders, another kind, or no enabled indexer SHALL fail with `400` saying why). Each folder SHALL be either an absolute path to an existing, readable directory, or a folder `smb://host[:port]/share/path` on one of the server's network shares (see `smb-shares`) that answers as a folder within 10 seconds, at the time it is added; otherwise the request SHALL fail with `400` naming the folder and the reason. A streaming library SHALL never be scanned: scan requests for it respond `409`, and scheduled and watched scans skip it. Replacing one folder of a library with another SHALL move the library's items to the new folder (stored paths rewritten), keeping their ids, watch history and artwork. Deleting a library SHALL remove it and its index but SHALL NOT modify any file on disk. Users without an admin role SHALL get `403` on every write.

#### Scenario: Create a movie library
- **WHEN** an admin creates a library named "Movies" of kind `movies` with folder `/media/movies`
- **THEN** the server responds `201` with the library, and a scan of that folder starts

#### Scenario: Folder does not exist
- **WHEN** an admin creates a library with folder `/does/not/exist`
- **THEN** the server responds `400` with a detail naming `/does/not/exist`

#### Scenario: Delete keeps files
- **WHEN** an admin deletes a library
- **THEN** its items disappear from the API and every file in its folders is still on disk

#### Scenario: Create a library on a share
- **WHEN** an admin creates a library of kind `music` with the folder `smb://nas.local/media/Music` on a listed share
- **THEN** the server responds `201`, and a scan of the share starts

#### Scenario: Share not listed
- **WHEN** an admin creates a library with the folder `smb://other.local/media/Music` and no share at that address is listed
- **THEN** the server responds `400` naming the folder

#### Scenario: A mounted folder moves onto its share
- **WHEN** an admin replaces a library's folder `/Volumes/media/Music` with `smb://nas.local/media/Music`, holding the same files
- **THEN** the library keeps its items, with the same ids, now at their share paths

#### Scenario: Create a streaming library
- **WHEN** an admin with one enabled indexer creates a library named "Stream movies" of kind `movies` with source `indexers` and no folders
- **THEN** the server responds `201` with the library, its source `indexers`, and no folders, and no scan starts

#### Scenario: Streaming without an indexer
- **WHEN** an admin with no enabled indexer creates a library with source `indexers`
- **THEN** the server responds `400` saying an indexer is needed first

#### Scenario: Streaming music
- **WHEN** an admin creates a library of kind `music` with source `indexers`
- **THEN** the server responds `400` saying streaming libraries hold movies or shows

### Requirement: Library response
A library SHALL be returned with its id, name, kind, source (`folders` or `indexers`), folders (none for a streaming library), creation time, whether a scan is running, the time of the last completed scan and the last scan error (if any). It SHALL also include statistics: the number of top-level items (for a streaming library, the visible ones), the number of media files, their total size in bytes, the number of items whose metadata is pending or failed, and up to eight sample top-level items (id, title, poster URL when one exists; items with posters first) for card artwork.

#### Scenario: Scan status is visible
- **WHEN** a client reads a library right after creating it
- **THEN** the response shows whether a scan is running and, once done, the last scan time

#### Scenario: Card statistics
- **WHEN** a client lists libraries after a movie library with 3 movies was scanned
- **THEN** that library reports 3 items, its file count and total size, and its 3 items as samples with their titles

#### Scenario: Streaming library card
- **WHEN** a client lists libraries and a streaming library holds 40 titles, 30 of them with a playable release
- **THEN** that library reports source `indexers`, no folders, 30 items, no files and size 0
