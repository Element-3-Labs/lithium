# libraries Specification

## Purpose
Lets admins define media libraries (a type plus folders on the server), decide which users can see each one, and pick folders through the API.

## Requirements

### Requirement: Library management
Admins (owner or admin role) SHALL create, read, update and delete libraries through `/api/v1/libraries`. A library SHALL have a name (1 to 100 characters), a kind (`movies`, `shows`, `music` or `other`, fixed after creation) and one or more folders. Each folder SHALL be either an absolute path to an existing, readable directory, or a folder `smb://host[:port]/share/path` on one of the server's network shares (see `smb-shares`) that answers as a folder within 10 seconds, at the time it is added; otherwise the request SHALL fail with `400` naming the folder and the reason. Replacing one folder of a library with another SHALL move the library's items to the new folder (stored paths rewritten), keeping their ids, watch history and artwork. Deleting a library SHALL remove it and its index but SHALL NOT modify any file on disk. Users without an admin role SHALL get `403` on every write.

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

### Requirement: Library response
A library SHALL be returned with its id, name, kind, folders, creation time, whether a scan is running, the time of the last completed scan and the last scan error (if any). It SHALL also include statistics: the number of top-level items, the number of media files, their total size in bytes, the number of items whose metadata is pending or failed, and up to eight sample top-level items (id, title, poster URL when one exists; items with posters first) for card artwork.

#### Scenario: Scan status is visible
- **WHEN** a client reads a library right after creating it
- **THEN** the response shows whether a scan is running and, once done, the last scan time

#### Scenario: Card statistics
- **WHEN** a client lists libraries after a movie library with 3 movies was scanned
- **THEN** that library reports 3 items, its file count and total size, and its 3 items as samples with their titles

### Requirement: Per-library access
The owner and admins SHALL see every library. A user SHALL see only libraries they were granted. `GET` and `PUT /api/v1/libraries/{id}/access` (admins only) SHALL read and replace the list of user ids granted access. A library a user cannot see SHALL respond `404` to that user, for the library and for all of its items.

#### Scenario: Ungranted user
- **WHEN** a user without access lists libraries and requests the library by id
- **THEN** the list does not include it and the direct request responds `404`

#### Scenario: Granted user
- **WHEN** an admin grants a user access to "Movies"
- **THEN** that user sees "Movies" in the library list and can browse its items

### Requirement: Folder picker
`GET /api/v1/filesystem?path=<dir>` (admins only) SHALL list the non-hidden subdirectories of an absolute server path (name and full path), plus the parent path. Without `path` it SHALL list the server user's home directory. A path that is not an existing, readable directory SHALL respond `400`. The library dialog's picker SHALL also browse the server's network shares (see `smb-shares`), through a choice between this server's folders and a share.

#### Scenario: Browse to a folder
- **WHEN** an admin requests `/api/v1/filesystem?path=/media`
- **THEN** the response lists the subdirectories of `/media` and the parent `/`
