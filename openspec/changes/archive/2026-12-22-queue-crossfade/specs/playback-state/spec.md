## ADDED Requirements

### Requirement: Crossfade from the queue
The queue panel SHALL have a Crossfade button that shows the length applying to what's playing (the videos' when a video plays, the songs' otherwise) beside its icon, "6 s" or "Off", named "Crossfade · 6 s" or "Crossfade · Off" (so the toolbar stays on one line), and opens Between songs (its length and "Not within an album") and Between videos: the settings of Settings → Playback, changed in both places at once and synced as they are. It SHALL show only the crossfades the device can do: songs not on the iPhone, videos only where two videos can play at once; with neither, there SHALL be no button. The Apple TV's queue SHALL offer the videos' crossfade only. The button and its controls SHALL be usable with a D-pad.

#### Scenario: Changing the songs' crossfade while listening
- **WHEN** a person opens the queue, then Crossfade, and sets Between songs to 4 seconds
- **THEN** the button reads "4 s" (named "Crossfade · 4 s"), and Settings → Playback shows 4 seconds

#### Scenario: A TV shell
- **WHEN** the queue's Crossfade is opened in a smart TV shell
- **THEN** it offers Between songs, not Between videos
