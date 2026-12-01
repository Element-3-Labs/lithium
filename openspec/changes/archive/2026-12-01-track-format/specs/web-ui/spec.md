## MODIFIED Requirements

### Requirement: Album track rows
Each track of an album SHALL be one focusable control showing its number, title and length (nothing when the length is unknown). Before the length, a library track SHALL show its format and bitrate, e.g. "FLAC · 1,411 kbps" or "MP3 · 320 kbps", leaving out whatever is unknown and hidden on narrow screens. Activating it SHALL play the album from that track in the music bar, or pause or resume it when it's the track the bar has. The track the bar has SHALL be marked (`aria-pressed`) and its label SHALL say "Pause" while it plays. The album SHALL offer a Play button that plays it from its first track.

#### Scenario: Pause from the row
- **WHEN** a person activates the row of the track that is playing
- **THEN** it pauses, and activating it again resumes it

#### Scenario: Format and bitrate
- **WHEN** an album's track is a FLAC file probed at 1,411,200 bits per second
- **THEN** its row shows "FLAC · 1,411 kbps" before its length
