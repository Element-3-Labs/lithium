## MODIFIED Requirements

### Requirement: Embedded torrent downloads
Admins SHALL add torrents with `POST /api/v1/downloads`, from a magnet link, a `.torrent` URL, or a search result, and with `POST /api/v1/downloads/torrent`, from the bytes of an uploaded `.torrent` file (up to 10 MB). The server downloads them with its embedded engine into the downloads folder. Adding a torrent already present SHALL respond `409`; a body that isn't a torrent file SHALL respond `400`. A download MAY record the wanted entry, season and episodes it was grabbed for.

Downloads SHALL survive a server restart. `GET /api/v1/downloads` SHALL list each download with its name, size, progress, speeds, time remaining, state and share ratio.

#### Scenario: Download from a peer
- **WHEN** an admin adds a torrent that a reachable peer seeds
- **THEN** its progress reaches 100%, and the files are in the downloads folder

#### Scenario: Upload a torrent file
- **WHEN** an admin uploads a `.torrent` file on the Downloads page
- **THEN** the download starts under the torrent's name, and the page asks where its files go

#### Scenario: Not a torrent file
- **WHEN** an admin uploads a file that isn't a torrent
- **THEN** the server responds `400` and adds nothing
