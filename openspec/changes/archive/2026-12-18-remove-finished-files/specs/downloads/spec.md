## MODIFIED Requirements

### Requirement: Download control
Admins SHALL pause, resume and remove downloads, one at a time or all at once. Pausing SHALL also pause a download waiting its turn in the queue, or one still fetching its details, and SHALL leave the others paused when one can't be. Removing SHALL keep the files unless `delete_files` is set. **Remove completed** (`POST /api/v1/downloads/remove-finished`) SHALL remove every finished download and delete its files from the downloads folder, except a file a library holds there (that download's files then all stay); the libraries' own copies are never touched. A download SHALL stop seeding once it reaches the configured share ratio or seeding time; a limit of 0 means no limit. A download grabbed from an indexer with its own seeding rules SHALL instead follow those rules: both limits must be met.

Torrents marked private SHALL use only their trackers: no DHT and no peer exchange.

Once a download has stopped seeding and is imported into a library, the server SHALL delete its files from the downloads folder, provided every file imported from it is still in the library and none of its files is a library file itself. The download SHALL stay listed with `files_removed` set, and can't be resumed. Streams and downloads not imported SHALL keep their files.

#### Scenario: Remove keeping files
- **WHEN** an admin removes a finished download without `delete_files`
- **THEN** it leaves the list, and its files stay on disk

#### Scenario: Pause all with a download waiting its turn
- **WHEN** one download runs and another waits its turn, and an admin chooses Pause all
- **THEN** both are paused and stay paused; Resume all brings the queue back as it was

#### Scenario: Remove completed deletes the downloads folder's copies
- **WHEN** an admin chooses Remove completed
- **THEN** the finished downloads leave the list and their files in the downloads folder are deleted

#### Scenario: A library inside the downloads folder
- **WHEN** a finished download's file is a library's own file, in the downloads folder
- **THEN** Remove completed removes the download from the list and keeps the file

#### Scenario: Private tracker minimum
- **WHEN** a download comes from an indexer requiring 72 hours of seeding
- **THEN** it keeps seeding for 72 hours, even if the global ratio is reached first

#### Scenario: Copy removed once shared
- **WHEN** a download imported into a library reaches its share ratio and stops seeding
- **THEN** its files are deleted from the downloads folder, the library's files stay, and the download is listed with `files_removed`

#### Scenario: Library file missing
- **WHEN** a download stops seeding but a file imported from it is no longer in the library
- **THEN** its files in the downloads folder stay
