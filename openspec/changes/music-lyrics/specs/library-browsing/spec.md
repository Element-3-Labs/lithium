## ADDED Requirements

### Requirement: Song lyrics
The server SHALL serve a song's lyrics to anyone who can see the song, read from a `.lrc` or `.txt` file with the song's name beside it, else from the song's embedded lyrics tag. Lines with LRC timestamps SHALL be returned as synced lines in time order, and the words also as plain text; text without timestamps SHALL be returned as plain text only. A song without lyrics SHALL answer 404. The server SHALL NOT fetch lyrics from online sources.

#### Scenario: A synced sidecar
- **WHEN** a song has `song.lrc` beside it with `[00:01.50]Hello` and `[00:00.20]Intro`
- **THEN** its lyrics are the synced lines Intro at 200 ms and Hello at 1500 ms

#### Scenario: Lyrics in the tags
- **WHEN** a song has no sidecar and its tags hold unsynced lyrics
- **THEN** its lyrics are that plain text

#### Scenario: No lyrics
- **WHEN** a song has neither
- **THEN** asking for its lyrics answers 404
