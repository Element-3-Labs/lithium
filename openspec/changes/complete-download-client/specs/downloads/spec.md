## ADDED Requirements

### Requirement: Download details
`GET /api/v1/downloads/{id}/details` SHALL return a download's files (path, size, bytes done, whether it is downloaded), trackers, info hash, source, folder, and added and finished dates. `PUT /api/v1/downloads/{id}/files` SHALL set which files are downloaded; at least one SHALL stay. The Downloads page SHALL show them in a popover opened from the row, not inline.

#### Scenario: Skip a sample
- **WHEN** an admin unticks a download's sample file in its details
- **THEN** the engine stops fetching it, and the other files keep downloading

### Requirement: Seed goal
A seeding download SHALL report its goal: the share ratio and seeding time it seeds towards (its indexer's rules, else the global settings) and how long it has seeded. The page SHALL show what is left.

#### Scenario: Time left to seed
- **WHEN** a download from an indexer requiring 72 hours of seeding has seeded 24 hours
- **THEN** its row says it seeds 2 days more

### Requirement: Download list tools
The Downloads page SHALL filter downloads by state (all, downloading, seeding, done, needing a library, failed, each with its count), sort them (added, name, progress, speed, size), and show a summary: total speeds, active and seeding counts, free space in the downloads folder, and the port status. `POST /api/v1/downloads/pause-all`, `POST /api/v1/downloads/resume-all` and `POST /api/v1/downloads/remove-finished` SHALL pause, resume, and remove finished downloads keeping their files.

#### Scenario: Remove finished
- **WHEN** an admin removes finished downloads
- **THEN** every download that finished leaves the list, its files stay on disk, and unfinished ones stay

### Requirement: Speed and active limits
Download settings SHALL hold a download and an upload limit (KB/s, defaults 2048 and 512) applied only while "Limit speed" is on, and a maximum of active downloads (default 3, 0 for no limit). Downloads over the maximum SHALL wait (state `waiting`) and start in queue order as others finish or pause. `PUT /api/v1/downloads/{id}/position` SHALL move a download in the queue.

#### Scenario: Fourth download waits
- **WHEN** three downloads are running and an admin adds a fourth
- **THEN** the fourth waits, and starts when one of the three finishes

### Requirement: Recheck
`POST /api/v1/downloads/{id}/recheck` SHALL verify the download's files on disk, refetch what is missing or damaged, and ask its trackers for peers again.

#### Scenario: Damaged file
- **WHEN** a finished download's file was changed on disk and the admin rechecks it
- **THEN** the download fetches the damaged pieces again

### Requirement: Port forwarding
With UPnP on (the default), the server SHALL ask the router to forward the torrent port, retry with a permanent lease when the router only accepts those, and move to a free port when the router says the port is taken. `GET /api/v1/downloads` SHALL report the port and its status: open, refused (with the reason), no router found, or off.

#### Scenario: Port taken on the router
- **WHEN** the router refuses the torrent port because another device has it
- **THEN** the server switches to another port, forwards it, and reports it open on the new port

### Requirement: Download alerts
A download without a library SHALL notify admins when it finishes, as imported downloads do.

#### Scenario: Finished without a library
- **WHEN** a download that has no library finishes
- **THEN** admins get a "Downloaded" notification with its name

### Requirement: Download posters
Each download with a destination SHALL carry the poster (or album cover) of its title, and the Downloads page SHALL show it on the row.

#### Scenario: A movie download
- **WHEN** a download goes to a movie whose poster is known
- **THEN** its row shows that poster
