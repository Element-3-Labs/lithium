## ADDED Requirements

### Requirement: Apple TV player controls match the web's
The Apple TV video player SHALL show the web's controls instead of the system's: on top, Close player, Play on another screen (when another screen accepts casts) and Stream info; at the bottom, the scrubber with thumbnail previews, the elapsed time, "Ends at …" and the time left, the title (and the episode line), Back 10 seconds, Play or Pause, Forward 30 seconds, Next episode (for an episode with a next one), Episodes (for an episode) and Settings. Play SHALL be focused when the controls open. The controls SHALL hide after 3 seconds without a press while playing, 5 seconds when paused, and any press SHALL show them again. Track names SHALL be language names ("French"), never codes.

#### Scenario: Opening the player
- **WHEN** the person plays a movie
- **THEN** the controls show with Play/Pause focused, the time left and "Ends at"

#### Scenario: Controls hide
- **WHEN** nothing is pressed for 3 seconds while playing
- **THEN** the controls fade out, and the next press shows them again

### Requirement: Apple TV player seeking with the Siri Remote
With the controls hidden, a click or swipe left or right SHALL move the position 10 seconds back or 30 seconds ahead (held, 30-second steps), showing the controls; the move SHALL apply 800 ms after the last press. On the focused scrubber, left and right SHALL move its handle the same way, and select SHALL apply it at once. The ⟲ and ⟳ buttons SHALL seek 10 seconds back and 30 seconds ahead at once. Menu SHALL close an open panel, else leave the player, saving the position.

#### Scenario: Seeking ahead
- **WHEN** the person clicks right twice with the controls hidden
- **THEN** the scrubber shows 60 seconds ahead and playback continues from there

#### Scenario: Leaving saves the place
- **WHEN** the person presses Menu a few seconds into a movie
- **THEN** the title page shows "Resume from …"

### Requirement: Apple TV player panels and overlays match the web's
Settings SHALL open a side panel with Audio (when there are several tracks), Subtitles (Off and each track, Off focused), Subtitle size (Small, Medium, Large, kept on the device) and Quality (Original, 20, 8, 4, 2 Mb/s). Stream info SHALL list how it plays and the source file (Playback, Why, Quality, Server, Container, Video, HDR, Audio, Bitrate, Size). Episodes SHALL list the season's episodes with the one playing marked and focused; selecting another plays it. "Skip intro" and "Skip credits" SHALL show inside known markers; "Up next" SHALL show at the credits or 30 seconds before the end with a 10-second countdown, Play now and Cancel; paused with the controls hidden, the pause screen SHALL show the title, episode line and overview.

#### Scenario: Choosing the audio
- **WHEN** the person opens Settings on a file with English and French audio
- **THEN** the Audio group reads "English" and "French", and choosing one plays on in that language from the same place

#### Scenario: Up next
- **WHEN** an episode with a next one reaches its last 30 seconds
- **THEN** "Up next" shows the next episode and plays it when the countdown ends, unless cancelled
