## ADDED Requirements

### Requirement: Music bar
Music SHALL play in a bar along the bottom of every page rather than in the full-screen player. The bar SHALL show the track's cover, title and album, with previous, play/pause, next, a seek bar with times, volume and close. It SHALL play the album's tracks in order to the album's end, and keep playing while the person moves between pages. It SHALL NOT take focus or keys from the page, and pages SHALL leave room for it at their bottom. Video keeps the full-screen player.

#### Scenario: Keeps playing elsewhere
- **WHEN** a person plays a track and then opens Discover
- **THEN** the track keeps playing in the bar

#### Scenario: Next track
- **WHEN** a track ends and the album has another after it
- **THEN** the bar plays the next one

### Requirement: Album track rows
Each track of an album SHALL be one focusable control showing its number, title and length (nothing when the length is unknown). Activating it SHALL play the album from that track in the music bar, or pause or resume it when it's the track the bar has. The track the bar has SHALL be marked (`aria-pressed`) and its label SHALL say "Pause" while it plays. The album SHALL offer a Play button that plays it from its first track.

#### Scenario: Pause from the row
- **WHEN** a person activates the row of the track that is playing
- **THEN** it pauses, and activating it again resumes it

### Requirement: No pages for songs
Songs SHALL NOT have a page of their own: a song's address SHALL open its album (replacing the address), and a song's tile SHALL open its album.

#### Scenario: Song address
- **WHEN** a person opens `/title/s-<server>-<song id>`
- **THEN** they land on the song's album

### Requirement: No "watched" for music
Artists, albums and songs SHALL NOT offer Mark watched or Mark unwatched, nor show watched marks, unwatched counts or resume progress. A music library SHALL NOT offer the Unwatched filter, and its "Recently watched" sort SHALL read "Recently played". Songs SHALL start from their beginning.

#### Scenario: Album page
- **WHEN** a person opens an album
- **THEN** there is no Mark watched action on it
