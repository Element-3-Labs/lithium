## ADDED Requirements

### Requirement: A linked server downloads only when allowed
An admin SHALL be able to let each linked server download the files of the libraries it sees. It SHALL be off by default, and checked on every file.

#### Scenario: Off by default
- **WHEN** Nicolas links his server with Olivier's
- **THEN** Olivier sees no download button on Nicolas's titles, and Nicolas's server refuses to give the files

#### Scenario: Turned off again
- **WHEN** Nicolas turns it off while Olivier downloads
- **THEN** the download fails and says that Nicolas's server doesn't allow it

### Requirement: Admins download what is missing
On a title a linked server has and lets download, an admin SHALL be able to download to their server what it lacks of it, and SHALL first see the files' number, size, source and destination. Others SHALL NOT see the action.

#### Scenario: An album not here
- **WHEN** Olivier opens an album only Nicolas has and chooses Download
- **THEN** its songs come to Olivier's music library, and play from his server

#### Scenario: Part of it is here
- **WHEN** Olivier has two songs of three
- **THEN** only the third comes

#### Scenario: Shown in a library without a folder
- **WHEN** the title is in a library made for the link
- **THEN** Olivier chooses one of his libraries of that kind that has a folder

### Requirement: Downloaded files are filed as imports
Files SHALL be named with the library's naming, as a torrent import's are, with their subtitles, lyrics and cover. A file already there SHALL NOT be overwritten.

#### Scenario: A film with subtitles
- **WHEN** a film named by its release comes with a subtitle
- **THEN** both take the library's name for that film, in its folder

### Requirement: The title stays the same one
A downloaded file SHALL join the title already shown. Its favorites, playlists and history SHALL stay, and the title SHALL stay once the servers are unlinked.

#### Scenario: Unlinked after
- **WHEN** Olivier downloads an album, then unlinks
- **THEN** the album is still there, once, and still in the playlists it was in

### Requirement: Downloads are followed
The Downloads page SHALL list these downloads with their source and progress, and let an admin pause, resume, retry and cancel them. A download SHALL go on where it stopped after a cut or a restart, and wait while the other server is out of reach.

#### Scenario: The friend's computer sleeps
- **WHEN** Nicolas's server goes off halfway
- **THEN** the download waits, and goes on from there once it answers
