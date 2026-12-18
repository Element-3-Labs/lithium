## MODIFIED Requirements

### Requirement: Embedded torrent downloads
Admins SHALL add torrents with `POST /api/v1/downloads`, from a magnet link, a `.torrent` URL, or a search result. The server downloads them with its embedded engine into the downloads folder. Adding a torrent already present SHALL respond `409`. A download MAY record the wanted entry, season and episodes it was grabbed for.

Downloads SHALL survive a server restart. `GET /api/v1/downloads` SHALL list each download with its name, size, progress, speeds, time remaining, state and share ratio, and the name of the indexer it was grabbed from when there is one. The Downloads page SHALL show that indexer on each download.

#### Scenario: Download from a peer
- **WHEN** an admin adds a torrent that a reachable peer seeds
- **THEN** its progress reaches 100%, and the files are in the downloads folder

#### Scenario: Indexer shown
- **WHEN** a download was grabbed from the indexer "Example Tracker"
- **THEN** the list gives it `indexer_name` "Example Tracker", and the Downloads page shows "From Example Tracker" on it

#### Scenario: Added by hand
- **WHEN** an admin adds a magnet link with no indexer
- **THEN** its `indexer_name` is empty, and the page names no indexer
