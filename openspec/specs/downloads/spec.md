# downloads Specification

## Purpose
TBD - created by archiving change add-torrent-engine. Update Purpose after archive.

## Requirements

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

### Requirement: Download destination
A download MAY have a destination: a library and a title (a TMDB movie or a TVmaze show, with a season and episodes for shows).
- When the download is added with a destination, Lithium SHALL link it to that title's Wanted entry. When there is none, it SHALL create one that is not monitored.
- The download SHALL be imported into its own library, which MAY differ from the Wanted entry's.
- A movie SHALL need a movies library, and a show a shows library.

`PUT /api/v1/downloads/{id}/destination` SHALL set, change or clear the destination until the download is imported (`409` afterwards). A finished download SHALL be imported once it gets a destination.

#### Scenario: Grab into a chosen library
- **WHEN** an admin grabs a release into the "Kids TV" library as Firefly, season 1, episode 2
- **THEN** a not-monitored Firefly entry is created, and when the download finishes, the episode is imported into "Kids TV" with that library's naming

#### Scenario: Destination set later
- **WHEN** a magnet added without a destination has finished, and the admin then chooses a library and title
- **THEN** the files are imported into that library

#### Scenario: Wrong library kind
- **WHEN** a movie is sent to a shows library
- **THEN** the server responds `400`, and nothing is added

### Requirement: Identify a release
`GET /api/v1/releases/identify?name=` SHALL parse a release name into a title, year, season and episodes. It SHALL return matching movies (TMDB) or shows (TVmaze), the best match first.

#### Scenario: Episode release
- **WHEN** the name is `Firefly.S01E02.Bushwhacked.720p.WEB-DL`
- **THEN** the kind is show, season 1, episode 2, and the first match is Firefly

### Requirement: Leftover files
A file in the downloads folder SHALL count as a leftover when it is no file of a torrent in the engine and doesn't lie under the name of any download in the list whose files are still there. While the engine isn't running, nothing counts as a leftover.

A leftover that is a library file Lithium imported (the same file, or one of the same size and content on a local disk) SHALL be deleted by the periodic check. `GET /api/v1/downloads/leftovers` SHALL list the other leftovers (path below the downloads folder, size) to admins; `DELETE /api/v1/downloads/leftovers` SHALL delete those of the paths given that are leftovers, and no other file, then remove the folders it left empty.

#### Scenario: A leftover in a library
- **WHEN** a download was removed keeping its files, and one of them is an identical copy of a file it was imported as
- **THEN** the periodic check deletes it from the downloads folder

#### Scenario: An unknown leftover
- **WHEN** a file in the downloads folder belongs to no download and to no library
- **THEN** it is listed by `GET /downloads/leftovers`, and only deleted when an admin deletes it

#### Scenario: Not a leftover
- **WHEN** an admin asks to delete the file of a download still in the list, or a path outside the downloads folder
- **THEN** nothing is deleted

### Requirement: Act on several downloads
The Downloads page SHALL let an admin pick several downloads and act on them together. A **Select** button SHALL start selecting; while selecting, each row SHALL show a check box, reachable and ticked with the keyboard or a remote, and a click on the row SHALL tick it, Shift-click a range. ⌘/Ctrl-click on a row SHALL start selecting with it. Escape or **Done** SHALL end selecting, and Escape SHALL then not also go back a page.

The selection bar SHALL say how many are picked, offer **Select all** and **Clear**, and offer only the actions that apply to at least one picked download: **Pause** (downloading, seeding, queued or waiting), **Resume** (paused or completed, with their files still in the downloads folder), **Check files again** (with their files, not queued), **Remove from list** and **Delete with files**. Each action SHALL apply only to the picked downloads it fits. Remove and delete SHALL ask first; deleting SHALL name how many downloads and their size. After an action the page SHALL say how it went, naming failures, end selecting and show the list as it is. A single download's Pause or Resume that fails SHALL say why, and the list SHALL be reloaded after any action, whether it succeeded or not.

#### Scenario: Pause the running ones
- **WHEN** an admin picks a downloading, a paused and a cleaned-up download and chooses Pause
- **THEN** only the downloading one is paused, the page says "Paused 1 download", and selecting ends

#### Scenario: A failure is told
- **WHEN** resuming a picked download fails
- **THEN** the page says "0 of 1 resumed" with the reason

#### Scenario: Delete with files
- **WHEN** an admin picks three downloads and chooses Delete with files, then confirms the dialog that names "3 downloads" and their size
- **THEN** each is removed with `delete_files` set, and the page says "Deleted 3 downloads"

#### Scenario: Nothing to resume for cleaned-up downloads
- **WHEN** every picked download had its files removed from the downloads folder
- **THEN** the bar offers neither Resume nor Check files again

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
