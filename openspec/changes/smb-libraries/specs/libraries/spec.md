## MODIFIED Requirements

### Requirement: Library management
Admins (owner or admin role) SHALL create, read, update and delete libraries through `/api/v1/libraries`. A library SHALL have a name (1 to 100 characters), a kind (`movies`, `shows`, `music` or `other`, fixed after creation) and one or more folders. Each folder SHALL be either an absolute path to an existing, readable directory, or a network share address with its credentials (see `smb-shares`) that the server can reach and read, at the time it is added; otherwise the request SHALL fail with `400` naming the folder and the reason. Deleting a library SHALL remove it and its index but SHALL NOT modify any file on disk. Users without an admin role SHALL get `403` on every write.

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
- **WHEN** an admin creates a library of kind `music` with the folder `smb://nas.local/media/Music`, a username and a password
- **THEN** the server responds `201`, the folder shows `password_set: true`, and a scan of the share starts

#### Scenario: Share sign-in fails
- **WHEN** an admin creates a library with a share folder and a wrong password
- **THEN** the server responds `400` naming the folder and saying the sign-in failed

### Requirement: Folder picker
`GET /api/v1/filesystem?path=<dir>` (admins only) SHALL list the non-hidden subdirectories of an absolute server path (name and full path), plus the parent path. Without `path` it SHALL list the server user's home directory. A path that is not an existing, readable directory SHALL respond `400`. The picker SHALL also browse network shares (see `smb-shares`), and the add/edit library dialog SHALL offer a choice between a local folder and a network share.

#### Scenario: Browse to a folder
- **WHEN** an admin requests `/api/v1/filesystem?path=/media`
- **THEN** the response lists the subdirectories of `/media` and the parent `/`
