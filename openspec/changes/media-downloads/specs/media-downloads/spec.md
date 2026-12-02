## ADDED Requirements

### Requirement: The server allows downloads or not
The server settings (`GET` and `PUT /api/v1/settings/server`) SHALL carry `downloads`: whether people may download media from this server. It SHALL be **off** on a new server and after an upgrade. Only administrators SHALL change it, like the other server settings. While it is off, nobody SHALL download, whatever their own permission.

#### Scenario: A new server
- **WHEN** the owner sets up a server
- **THEN** `downloads` is off, and a download request answers `403`

### Requirement: Each person may download or not
Every account SHALL have a download permission, returned on user responses as `downloads`. Each response also SHALL carry `can_download`, which is true only when the server allows downloads too.
- Its default SHALL be **allowed** for local accounts and **not allowed** for remote (friend) accounts.
- `PATCH /api/v1/users/{id}` with `downloads` SHALL set it, for local and remote accounts, with the same rights as other account changes (admins, not on the owner).

#### Scenario: The household
- **WHEN** the owner turns downloads on
- **THEN** Sam (a local account, never changed) has `can_download` true

#### Scenario: A friend
- **WHEN** the owner turns downloads on
- **THEN** a friend's account has `can_download` false until an admin sets its `downloads` to true

#### Scenario: Switched off for someone
- **WHEN** an admin sets `downloads` false for Robin
- **THEN** Robin's download requests answer `403`

### Requirement: Download links
`POST /api/v1/items/{id}/download` SHALL answer, for a person who can download and can see the item, `{ url, name, size, files }`:
- **The files:**
  - for a movie, episode, video or track, its file (the first by path, the one the title page plays);
  - for a show, season, artist or album, the file of every title in it that the person can see (library access and age limit apply to each), in order.
- **`url`** is a link that authorizes itself (`/api/v1/download/{token}`, with an unguessable token) and SHALL work for 10 minutes after it was given, for that person and those files.
- **`name`** is the file name, or the item's title with `.zip` for several files.

It SHALL answer `403` when the person can't download, `404` when they can't see the item, and `404` when it has no file.

#### Scenario: Not for a kid
- **WHEN** a profile limited to age 12 asks to download a movie rated 16
- **THEN** the server answers `404`

#### Scenario: An album with a hidden track
- **WHEN** a person downloads an album, one of whose tracks is above their age limit
- **THEN** the files list leaves that track out

### Requirement: Downloading
`GET /api/v1/download/{token}` SHALL need no other sign-in:
- **One file:** the original file, with `Content-Disposition: attachment` and its name, and byte ranges (so a download can resume).
- **Several files:**
  - **The archive:** one ZIP archive streamed as it is built, without compression. It holds the files in folders named after the titles (`Show/Season 01/<file>`, `Artist/Album/<file>`), with names made safe (no `..`, no path separators, no characters file systems refuse), and works for files and archives over 4 GB (ZIP64).
  - **The integrity:** each file's checksum SHALL be correct, so archive tools verify it.

An unknown or expired token SHALL answer `404`. A file on a network share or a torrent SHALL download the same way as a local file.

#### Scenario: A movie
- **WHEN** Sam opens a movie's download link
- **THEN** the browser saves `Heat (1995).mkv`, byte for byte the server's file

#### Scenario: An album
- **WHEN** Sam downloads an album of 12 tracks
- **THEN** the browser saves `Album.zip`, which `unzip -t` verifies, with the 12 tracks under `Artist/Album/`

#### Scenario: Too late
- **WHEN** a download link is opened 11 minutes after it was given
- **THEN** the server answers `404`

### Requirement: Download in the web UI
- **The Download button:** for people with `can_download`, title pages of movies, episodes, videos, tracks, shows, seasons, artists and albums SHALL offer **Download** with the size ("Download · 4.2 GB", or "Download all · 12 files, 8.1 GB"), and track and episode rows SHALL offer it in their menu. It SHALL save through the browser. In the desktop app it SHALL open the link in the default browser. TV mode SHALL NOT show it.
- **Owner and admin controls:**
  - The server settings page SHALL offer the switch "Allow people to download media".
  - The user dialog SHALL offer "Can download media" for local and friend accounts, showing the default that applies, and saying when downloads are off on the server.
- Everything SHALL work with a keyboard and D-pad.

#### Scenario: Turned on, then off for one person
- **WHEN** the owner allows downloads, then switches them off for Sam
- **THEN** Sam no longer sees Download, and Alex still does
