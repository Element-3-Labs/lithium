# play-queue Specification

## Purpose
TBD - created by archiving change play-queue. Update Purpose after archive.

## Requirements

### Requirement: Play at every level
Artists, albums, music libraries and "other" libraries SHALL offer Play and Shuffle. Play SHALL replace the queue with their tracks or videos (an artist's album by album, an album's in order) and play the first; Shuffle SHALL play them in a random order.

#### Scenario: Shuffle a library
- **WHEN** a person chooses Shuffle on a music library
- **THEN** its songs play in a random order in the bar

### Requirement: Play next and Add to queue
A song, an album, an artist or a video SHALL offer Play next, which inserts its tracks or videos right after what plays, and Add to queue, which adds them at the end. An empty queue SHALL start playing them.

#### Scenario: Play next
- **WHEN** a person chooses Play next on a song while another plays
- **THEN** that song plays after the current one, before the rest of the queue

### Requirement: Queue panel
A queue panel on the right SHALL list the queue with the current entry marked. It SHALL be opened from the player's queue button or the Q key (not while typing). It SHALL let a person:
- play any entry;
- reorder entries by dragging, with Move up and Move down buttons, and with Alt+↑ / Alt+↓ (focus following the entry);
- remove one entry, or several after selecting them;
- clear what comes after the current entry.

Removing the current entry SHALL play the one after it.

#### Scenario: Reorder with the keyboard
- **WHEN** a person presses Alt+↓ on an entry
- **THEN** it moves one place down and keeps focus

### Requirement: Repeat and shuffle
The player and the panel SHALL offer Repeat (off, the whole queue, this one) and Shuffle the queue. Shuffle SHALL reorder only what comes next, and Unshuffle SHALL bring back the order from before it, with entries added since then at the end. At the end of an entry, Repeat one SHALL play it again, Repeat all SHALL go on from the start after the last one, and off SHALL stop after the last one.

#### Scenario: Repeat one
- **WHEN** Repeat is set to this one and the song ends
- **THEN** the same song starts again

### Requirement: Music and video in one queue
A queue SHALL hold songs and videos together: songs play in the bar along the bottom, videos in the full-screen player, and when one ends the next plays in its own player. Closing a video SHALL keep the queue, shown in a small bar with Play.

#### Scenario: Videos in a row
- **WHEN** a library of two videos is played
- **THEN** the first plays full screen, then the second

### Requirement: Kept on this device
The queue SHALL be kept on the device and come back after a restart, put away and paused, never playing by itself. It SHALL be cleared by the bar's close button.

#### Scenario: After a reload
- **WHEN** a person reloads the app with a queue
- **THEN** a small bar shows what was current, with Play, and nothing plays

### Requirement: Previews in the queue
A Discover track's 30-second preview SHALL be a queue entry like a song: it plays in the bar along the bottom, straight from the store with no server session or progress, tagged "Preview" in the bar and the panel; when it ends the queue goes on. "Go to album" on a preview SHALL open its Discover album. Saved queues SHALL keep their previews.

#### Scenario: Mixed queue
- **WHEN** a queue holds a library song, then a preview, then a video
- **THEN** the song plays in the bar, then the preview in the bar, then the video full screen

### Requirement: Movies and episodes in the queue
The queue SHALL play movies and episodes too, full screen like video clips, so a playlist of any media plays in order. The queue panel SHALL save the queue as a playlist: the playing entry's server's items (previews can't go), saying what was left out.

#### Scenario: A playlist with a movie
- **WHEN** a playlist holding a track and a movie is played
- **THEN** the track plays in the music bar, then the movie plays full screen
