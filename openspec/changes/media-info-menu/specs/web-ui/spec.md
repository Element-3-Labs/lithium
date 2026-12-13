## ADDED Requirements

### Requirement: Media info from any media menu
Every menu on a library item (a tile, a title page's header, a track, playlist or queue row, the command palette's actions) SHALL offer Media info, which opens a dialog showing what the item is and, for each of its files, its name, size, container, length, overall bitrate and each video, audio and subtitle stream. A file the server can't read keeps its name and size. The dialog SHALL be usable with a keyboard or a remote alone (it scrolls with the arrow keys and closes with Back).

#### Scenario: A movie's file
- **WHEN** the person opens a movie tile's menu and chooses Media info
- **THEN** a dialog shows the movie's kind and year, and its file's container, resolution, codecs and bitrate

#### Scenario: A track in the queue
- **WHEN** the person chooses Media info on a song in the queue
- **THEN** the dialog shows the song's audio format and its file's audio stream
