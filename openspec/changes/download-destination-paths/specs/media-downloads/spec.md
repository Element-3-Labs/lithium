## ADDED Requirements

### Requirement: Where a download's files will be stored
For a download with a library to go to, admins SHALL see, before it's imported, each media file's path below the library folder as the import will name it, and whether the library renames downloads. When it can't be told yet (no library chosen, its files not known), the server SHALL say why.

#### Scenario: Renaming off
- **WHEN** a movie download goes to a library that doesn't rename downloads
- **THEN** its file keeps its name, in the movie's folder (`The Matrix (1999)/The.Matrix.1999.1080p.mkv`)

#### Scenario: Renaming on
- **WHEN** the library renames downloads
- **THEN** the path shows the name the library's naming gives it

#### Scenario: On the Downloads page
- **WHEN** an admin opens a download's files button
- **THEN** every file's path in the library is listed, and the row says the folder they share

#### Scenario: Files not known yet
- **WHEN** a magnet still waits for a peer to send its files' list
- **THEN** the folder is shown as the import will use it, the names are guessed from the release (one per wanted episode for a season pack, none for an album), and the plan says it's a guess
