## MODIFIED Requirements

### Requirement: Download control
Admins SHALL pause, resume and remove downloads. Removing SHALL keep the files unless `delete_files` is set. A download SHALL stop seeding once it reaches the configured share ratio or seeding time; a limit of 0 means no limit. A download grabbed from an indexer with its own seeding rules SHALL instead follow those rules: both limits must be met.

Torrents marked private SHALL use only their trackers: no DHT and no peer exchange.

Once a download has stopped seeding and is imported into a library, the server SHALL delete its files from the downloads folder, provided every file imported from it is still in the library and none of its files is a library file itself. The download SHALL stay listed with `files_removed` set, and can't be resumed. Streams and downloads not imported SHALL keep their files.

#### Scenario: Remove keeping files
- **WHEN** an admin removes a finished download without `delete_files`
- **THEN** it leaves the list, and its files stay on disk

#### Scenario: Private tracker minimum
- **WHEN** a download comes from an indexer requiring 72 hours of seeding
- **THEN** it keeps seeding for 72 hours, even if the global ratio is reached first

#### Scenario: Copy removed once shared
- **WHEN** a download imported into a library reaches its share ratio and stops seeding
- **THEN** its files are deleted from the downloads folder, the library's files stay, and the download is listed with `files_removed`

#### Scenario: Library file missing
- **WHEN** a download stops seeding but a file imported from it is no longer in the library
- **THEN** its files in the downloads folder stay
