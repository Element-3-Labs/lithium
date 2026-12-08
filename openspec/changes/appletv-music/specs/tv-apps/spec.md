## ADDED Requirements

### Requirement: Apple TV play queue matches the web's
The Apple TV app SHALL keep a play queue with the web's operations: Play (replacing the queue; the playing song pauses or resumes instead), Shuffle, Play next, Add to queue, Play from here, jump, Move up, Move down, Remove, Clear up next, Shuffle and Unshuffle the queue, and Repeat off, the whole queue or this one. Albums, artists, music libraries, tracks, playlists and Discover previews SHALL offer these actions where the web does, in its words. Nothing to play SHALL say "Nothing to play here." The queue SHALL be kept on the device across restarts, put away and paused, with where its song was.

#### Scenario: Playing an album
- **WHEN** the person selects Play on an album's page
- **THEN** its tracks fill the queue and the first one plays

#### Scenario: After a restart
- **WHEN** the app starts again after music played
- **THEN** the music bar shows the song it was on, paused at its place

### Requirement: Apple TV music playback
Each song SHALL play through a server playback session started with the Apple TV's music capabilities and stopped when the song goes, with progress saved every 10 seconds and on pause, end and leaving. Music SHALL go on in the background and show in the TV's Now Playing. The remote's Play/Pause SHALL play or pause the music outside the video player. Starting a video SHALL pause the music. When a song ends, the queue SHALL go on as Repeat says, or pause where the sleep timer says.

#### Scenario: A video starts
- **WHEN** music plays and the person plays a movie
- **THEN** the music pauses

### Requirement: Apple TV music bar
While the queue has a song, a music bar SHALL sit along the bottom of the main column on every page, sliding up in 320 ms when music starts and away in 220 ms when it stops. It SHALL show the cover, the title (which opens the full-screen player), the artist and album (each opening its page), Previous track, Play or Pause, Next track, the timeline, Shuffle, Repeat, Queue and "Stop and close the player". The remote SHALL reach it with Down, and pages SHALL end clear of it.

#### Scenario: Music starts
- **WHEN** a song starts playing
- **THEN** the bar slides up with its title and a Pause button

### Requirement: Apple TV full-screen player
The full-screen player SHALL show the song's cover blurred behind everything at 35% opacity, the cover and the song's names and controls in two columns, and open with Play focused. It SHALL offer Close the player, Stop, the timeline, Previous track, Play, Next track, Shuffle, Repeat, Queue, the sleep timer (in 15, 30, 45 or 60 minutes, at the end of this song or album, Turn off), Lyrics when the song has them, and "About this song" (genres, sound, equalizer, plays). Synced lyrics SHALL light the line being sung and keep it in view; OK on a line SHALL play from there. Menu SHALL put it away while the music goes on.

#### Scenario: Opening the full player
- **WHEN** the person selects the song's title in the bar
- **THEN** the full player opens with Play focused

#### Scenario: Seeking from the lyrics
- **WHEN** the person selects a synced line
- **THEN** the song plays from that line

### Requirement: Apple TV queue sheet
The queue sheet SHALL list the queue with "N up next", Shuffle, Repeat, Save and Clear up next. Each song SHALL offer Play from here, Move up, Move down and Remove, and its menu (Play, keeping the ones before; Go to album; Go to artist). Menu SHALL close it.

#### Scenario: Reordering
- **WHEN** the person selects Move up on a song
- **THEN** it moves one place up, and the playing song keeps playing

### Requirement: No equalizer on Apple TV
The Apple TV app SHALL NOT offer the equalizer, because Apple TV's audio player has none. Where the web shows the equalizer, the app SHALL say it isn't available on Apple TV and why.

#### Scenario: About this song
- **WHEN** the person opens "About this song"
- **THEN** the Equalizer line says it isn't available on Apple TV
