## ADDED Requirements

### Requirement: Speed schedule
With a schedule on, the server SHALL follow a weekly grid of 7 days × 24 hours (server local time), each hour set to Full speed, Limited or No transfer. Entering a Full speed hour SHALL turn "Limit speed" off and entering a Limited hour SHALL turn it on; turning the switch by hand SHALL hold until the hour's mode next changes. During a No transfer hour, downloads SHALL wait and nothing SHALL be uploaded. The list SHALL report the current mode and until when.

#### Scenario: Limited during the day
- **WHEN** Monday 08:00–23:00 is Limited, the rest Full speed, and the clock passes Monday 23:00
- **THEN** speed limits stop applying, and the list says full speed until Tue 08:00

#### Scenario: No transfer on Sunday
- **WHEN** every Sunday hour is No transfer and it is Sunday
- **THEN** no download runs and nothing is shared until Monday 00:00

### Requirement: Watch folder
With a watch folder set, the server SHALL add every `.torrent` file found in it as a download with no library, and rename the file `.torrent.added`; a file that isn't a torrent SHALL be renamed `.torrent.invalid`.

#### Scenario: A file saved by the browser
- **WHEN** a .torrent file appears in the watch folder
- **THEN** it is downloading within a minute, "Not in a library", and the file ends in `.added`

### Requirement: Low-disk guard
While free space on the downloads volume is under the threshold, unfinished downloads SHALL wait and the list SHALL report it; they SHALL resume once free space is 1 GB over the threshold. Seeding continues.

#### Scenario: Disk nearly full
- **WHEN** free space drops under 5 GB
- **THEN** downloads wait and the summary says why

### Requirement: Auto-remove when done
With it on, a download that reached its seed goal and was added to a library SHALL be removed from the list, keeping its files.

#### Scenario: Seeded and imported
- **WHEN** an imported download reaches its seed goal
- **THEN** it leaves the list and its files stay

### Requirement: Magnet links in the desktop app
The desktop app SHALL register as the `magnet:` handler; opening a magnet link SHALL show Downloads and ask for its library.

#### Scenario: Clicking a magnet link in a browser
- **WHEN** the user clicks a magnet link
- **THEN** the app comes forward on Downloads with the library dialog for it

### Requirement: Show files
In the desktop app connected to a server on the same computer, a download SHALL offer to show its files in the system file manager.

#### Scenario: Reveal a download
- **WHEN** the admin chooses "Show in Finder"
- **THEN** Finder opens on the download's folder

### Requirement: Music downloads play
A download's audio files SHALL be playable like its videos; a download with several files to play SHALL let the user pick one.

#### Scenario: An album
- **WHEN** the admin plays a download of an album
- **THEN** its tracks are listed in order and the chosen one plays

### Requirement: Stalled and failed alerts
An unfinished download with no peers and no new data for 30 minutes SHALL be marked stalled, shown as such, and notify admins once; a failed download SHALL notify too.

#### Scenario: No peers
- **WHEN** a download finds no peer for 30 minutes
- **THEN** its row says "No peers for 30 min" and admins get a notification

### Requirement: Download list tools
The Downloads page SHALL show a live graph of total speeds, let the admin select several downloads (pause, resume, recheck, remove them together), and add tracker URLs (`http`, `https`, `udp`) to a download; added trackers SHALL survive a restart.

#### Scenario: Bulk pause
- **WHEN** the admin selects three downloads and chooses Pause
- **THEN** the three pause

#### Scenario: Bad tracker
- **WHEN** the admin adds `ftp://x`
- **THEN** it is refused with a reason
