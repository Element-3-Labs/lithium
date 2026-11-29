# subtitles Specification

## Purpose
TBD - created by archiving change add-subtitle-search. Update Purpose after archive.

## Requirements

### Requirement: External subtitle tracks
Playback sessions SHALL offer, besides embedded tracks:
- subtitle files next to the video whose name starts with its name;
- subtitles Lithium downloaded for it.

Each SHALL be served as WebVTT, timed for the session, with the language and "forced" read from the file name. Lithium SHALL never modify or delete subtitle files next to the media.

#### Scenario: Sidecar file
- **WHEN** `Movie (2010).fr.forced.srt` sits next to `Movie (2010).mkv`
- **THEN** the session lists a French forced track that plays as WebVTT

### Requirement: OpenSubtitles search
Users who can play a file SHALL search OpenSubtitles for it in a language. Lithium SHALL try the file hash first, then the movie's or episode's ids, then the title. Results SHALL say whether they match the file exactly. Searching without a configured API key SHALL respond `400`.

#### Scenario: Hash match first
- **WHEN** OpenSubtitles has a subtitle for the file's hash and others for the same movie
- **THEN** the hash match is listed first and marked exact

### Requirement: Download subtitles
Users who can play a file SHALL download a search result. It SHALL be stored in the server's data folder, never next to the media, and SHALL appear as a track in new playback sessions. Downloaded subtitles SHALL be removable, and files next to the media SHALL never be removed.

#### Scenario: Download and play
- **WHEN** a user downloads an English result and restarts playback
- **THEN** the English track is offered, and no file was added to the media folder

### Requirement: Automatic languages
Admins SHALL set languages to fetch automatically (none by default). After an import, Lithium SHALL download the best hash or id match for each listed language the file lacks, embedded, beside it or downloaded. A failure SHALL never fail the import.

#### Scenario: Missing French
- **WHEN** French is listed and an imported movie has only English
- **THEN** the best French match is downloaded

### Requirement: Provider credentials
The OpenSubtitles API key and password SHALL be write-only.

#### Scenario: Settings read back
- **WHEN** an admin reads the subtitle settings
- **THEN** the response says whether a key and password are set, and never contains them
