# downloads Specification

## Purpose
TBD - created by archiving change add-torrent-engine. Update Purpose after archive.

## Requirements

### Requirement: Embedded torrent downloads
Admins SHALL add torrents with `POST /api/v1/downloads`, from a magnet link, a `.torrent` URL, or a search result. The server downloads them with its embedded engine into the downloads folder. Adding a torrent already present SHALL respond `409`. A download MAY record the wanted entry, season and episodes it was grabbed for.

Downloads SHALL survive a server restart. `GET /api/v1/downloads` SHALL list each download with its name, size, progress, speeds, time remaining, state and share ratio.

#### Scenario: Download from a peer
- **WHEN** an admin adds a torrent that a reachable peer seeds
- **THEN** its progress reaches 100%, and the files are in the downloads folder

### Requirement: Download control
Admins SHALL pause, resume and remove downloads. Removing SHALL keep the files unless `delete_files` is set. A download SHALL stop seeding once it reaches the configured share ratio or seeding time; a limit of 0 means no limit. A download grabbed from an indexer with its own seeding rules SHALL instead follow those rules: both limits must be met.

Torrents marked private SHALL use only their trackers: no DHT and no peer exchange.

#### Scenario: Remove keeping files
- **WHEN** an admin removes a finished download without `delete_files`
- **THEN** it leaves the list, and its files stay on disk

#### Scenario: Private tracker minimum
- **WHEN** a download comes from an indexer requiring 72 hours of seeding
- **THEN** it keeps seeding for 72 hours, even if the global ratio is reached first

### Requirement: Network interface binding
When an interface is configured, the engine SHALL only use that interface. If the interface is unavailable, downloads SHALL stop with an error rather than use another network.

#### Scenario: VPN down
- **WHEN** the configured interface does not exist
- **THEN** the engine reports an error and transfers nothing

### Requirement: Usenet releases
Adding a Usenet release SHALL respond `400`, explaining that an external Usenet client is needed.

#### Scenario: NZB grabbed
- **WHEN** an admin grabs a release from a Newznab indexer
- **THEN** the server responds `400` with that explanation

### Requirement: Download settings
Admins SHALL set the downloads folder by browsing the server's folders or by typing an absolute path. Saving SHALL validate every field before writing any. A rejected save SHALL leave all settings unchanged.

#### Scenario: Pick the folder
- **WHEN** an admin chooses "Browse…", opens `/srv`, and picks `downloads`
- **THEN** the field holds `/srv/downloads`, and saving uses it

#### Scenario: One bad field
- **WHEN** an admin saves a new episode template with a relative downloads folder
- **THEN** the server responds `400`, and the episode template is unchanged
