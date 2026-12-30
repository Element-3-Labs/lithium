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
A song, an album, an artist or a video SHALL offer Play next, which inserts its tracks or videos right after what plays, and Add to queue, which inserts them after the person's other additions (made with Play next or Add to queue) that follow what plays, before the tracks the queue goes on with by itself (the rest of an album, artist or playlist, a radio's or a path's tracks). An empty queue SHALL start playing them. Tracks the queue adds by itself (a radio's refills, a "sounds like" path) SHALL go at its end.

#### Scenario: Play next
- **WHEN** a person chooses Play next on a song while another plays
- **THEN** that song plays after the current one, before the rest of the queue

#### Scenario: Add to queue plays before the rest of the album
- **WHEN** track 1 of an album plays, the person chooses Play next on song A, then Add to queue on song B
- **THEN** the queue is track 1, A, B, then the album's track 2, 3 and on

### Requirement: Queue panel
A queue panel on the right SHALL list the queue with the current entry marked. It SHALL open scrolled so that the two entries before the current one show at the top and the current one right after them (fewer when there aren't two before it, or when the list ends first). It SHALL be opened from the player's queue button or the Q key (not while typing). Above the person's additions right after the current entry it SHALL show the heading "Next in queue", and above the tracks the queue goes on with by itself "Then, from <name>" ("Next, from <name>" when there are no additions), where the name is the radio's, else the album all of them share, else their shared artist; with no shared name the heading is "Then" or "Next". It SHALL let a person:
- play any entry;
- reorder entries by dragging, with Move up and Move down buttons, and with Alt+↑ / Alt+↓ (focus following the entry);
- remove one entry, or several after selecting them;
- clear what comes after the current entry.

Removing the current entry SHALL play the one after it.

#### Scenario: Opened far into a long queue
- **WHEN** the 300th entry of a long queue plays and a person opens the panel
- **THEN** the 298th and 299th entries are at the top of the list, and the 300th, marked, is right under them

#### Scenario: Reorder with the keyboard
- **WHEN** a person presses Alt+↓ on an entry
- **THEN** it moves one place down and keeps focus

#### Scenario: The two parts of what comes next
- **WHEN** an album plays and the person added two songs
- **THEN** the panel shows them under "Next in queue", and the album's next tracks under "Then, from <album>"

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

### Requirement: System media keys and controls
While something plays on this device, the keyboard's media keys, headphone buttons and the system's media controls SHALL play, pause, seek, and go to the next or previous item in the queue, and the system's Now Playing SHALL show its title, its artist or show line, and its artwork. Next and previous SHALL be unavailable at the queue's ends. A per-device setting, on by default, SHALL turn this off, leaving those keys to other apps.

#### Scenario: Pausing with a media key
- **WHEN** music plays in the bar and the person presses ⏯ on the keyboard
- **THEN** the music pauses, and pressing it again resumes it

#### Scenario: Next from headphones
- **WHEN** the queue has a next item and the person presses next on their headphones
- **THEN** the next item plays and Now Playing shows its title

#### Scenario: Last item
- **WHEN** the last item in the queue plays
- **THEN** next is unavailable in the system's controls

#### Scenario: Turned off
- **WHEN** the person turns off "Control playback with media keys" in Settings
- **THEN** Lithium no longer handles media keys or shows in the system's Now Playing on this device
