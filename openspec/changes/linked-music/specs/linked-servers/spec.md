## ADDED Requirements

### Requirement: Music libraries are shared over a link
An admin SHALL be able to share music libraries with a linked server, and the other admin to show each in a music library, in a new one, or nowhere. Only what is shown SHALL be copied: never a song's file, nor its path.

#### Scenario: A friend's music
- **WHEN** Olivier shares his Music and Nicolas shows it in his own
- **THEN** Olivier's artists and albums are in Nicolas's library with their covers, and each song plays from Olivier's server

#### Scenario: No longer shared
- **WHEN** Olivier stops sharing it, or either unlinks
- **THEN** what came from Olivier leaves Nicolas's library, and Nicolas's own music stays

#### Scenario: A server from before
- **WHEN** the other server's version can't show music
- **THEN** it isn't offered the music library, and the rest of the link works

### Requirement: The same album shows once
A linked album SHALL join one already in the library only when the artist is the same, its MusicBrainz id or title is the same, and all the songs of one are in the other. A song with a file on the server SHALL play from it first.

#### Scenario: Both have the album
- **WHEN** both servers have "Early" with the same songs
- **THEN** it shows once, and plays the server's own files

#### Scenario: Another edition
- **WHEN** the friend's "Early (Live)" has other songs
- **THEN** both albums show

### Requirement: One listener is one stream
The songs a device opens around the one playing SHALL count as one stream on the server that shares them, which SHALL NOT be told who listens.

#### Scenario: One stream allowed
- **WHEN** the link allows one stream and Sam plays an album, each next song loaded ahead
- **THEN** it plays through, and a second person is told the server is busy
