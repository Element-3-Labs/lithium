## ADDED Requirements

### Requirement: Full-screen music player
The web UI SHALL show the playing song full screen on request, on every window width: its cover, title, artist and album (linking to their pages), the timeline, playback, shuffle, repeat, queue, sleep timer and details controls, over the album's colours. It SHALL open from the music bar's cover or title, the `N` key and the command palette, and close with its chevron, Escape, the system's Back (without leaving the page) or a swipe down. Every swipe SHALL have a button that does the same.

#### Scenario: Opening from the music bar
- **WHEN** someone taps the music bar's title on a phone
- **THEN** the player fills the screen with the song's cover, names and controls, focus on play/pause

#### Scenario: Back
- **WHEN** they press Back with the full player open
- **THEN** it closes and the page under it stays

#### Scenario: Next song
- **WHEN** they skip to the next song with the full player open
- **THEN** it stays open on the new song

#### Scenario: Album link
- **WHEN** they follow the album link from the full player
- **THEN** the album page opens, and Back from it returns to the page under the player

### Requirement: Sleep timer
The music player SHALL offer a sleep timer: in 15, 30, 45 or 60 minutes, fading out over the last 10 seconds then pausing, or at the end of the current song or album, where the queue moves on paused. It SHALL show what is left and be cancellable. It SHALL apply to this device only and not be kept across restarts.

#### Scenario: End of album
- **WHEN** the timer is set to the end of the album and the album's last song ends
- **THEN** the queue moves to the next song, paused, and the timer is off

#### Scenario: Timed stop
- **WHEN** the timer was set for 15 minutes and they pass
- **THEN** the music has faded out and is paused

### Requirement: Album colours while music plays
While music plays, outside TV mode, the web UI SHALL take the playing album's colours (when artwork colours are on), and a title page opened since SHALL show its own.

#### Scenario: A song starts
- **WHEN** a song starts from an album with artwork colours
- **THEN** the app's background and accent take that album's colours

### Requirement: Phone music bar
Below 640 px, the music bar SHALL show the cover, title and artist, play/pause and next, with a line along its top showing the song's progress; swiping it sideways SHALL skip, and up SHALL open the full player.

#### Scenario: Swiping the bar
- **WHEN** someone swipes the music bar to the left on a phone
- **THEN** the next song plays
