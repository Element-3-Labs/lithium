## ADDED Requirements

### Requirement: Lyrics from LRCLIB
When asked to fetch a song's lyrics and the song has none of its own, the server SHALL look them up on LRCLIB by artist, title, album and length, preferring synced lyrics, and accept a search result only within 3 seconds of the song's length. It SHALL keep what it finds where the library keeps artwork: beside the song as `<name>.lrc` (synced) or `<name>.txt` (plain) when artwork goes next to the media, never replacing a file Lithium didn't write; in the server's data folder when artwork goes there or the song's folder can't be written; nowhere when artwork isn't stored. Lyrics kept in the data folder SHALL be served like the song's own. A song LRCLIB doesn't know, or marks instrumental, SHALL answer 404; LRCLIB unreachable SHALL answer 502. A song that already has lyrics SHALL be answered with them, without asking LRCLIB.

#### Scenario: Downloaded beside the song
- **WHEN** someone fetches the lyrics of a song without any, in a library storing artwork next to the media, and LRCLIB has synced lyrics for it
- **THEN** they are returned as synced lines and `<song>.lrc` is written beside the file

#### Scenario: Kept by the server
- **WHEN** the same happens in a library storing artwork in the server's data folder
- **THEN** nothing is written beside the song, and asking for its lyrics later returns them

#### Scenario: Not found
- **WHEN** LRCLIB has nothing within 3 seconds of the song's length
- **THEN** fetching answers 404 and nothing is stored
