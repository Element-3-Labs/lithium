## ADDED Requirements

### Requirement: Music goes on out of sight on iPhone and iPad
While a song or a station plays in the iPhone and iPad app, it SHALL go on with the screen locked or another app in front, and the queue SHALL go on to the next songs by itself, for as long as there are some. iOS SHALL NOT suspend the app or its page meanwhile.

#### Scenario: The phone locks during an album
- **WHEN** an album plays and the phone is locked, or another app is opened
- **THEN** its songs play to the end, one after another, without the app being opened again

### Requirement: The lock screen shows and drives what plays
On iPhone and iPad the lock screen, Control Center and CarPlay SHALL show the playing song, its cover and whether it plays, and their Play, Pause, Next, Previous and time bar SHALL act on it. When iOS pauses the song (a call, headphones unplugged) the app SHALL show it paused, and SHALL play on after a call when iOS allows it.

#### Scenario: The next song starts
- **WHEN** a song ends with the phone locked
- **THEN** the lock screen shows the next song, playing

#### Scenario: A call
- **WHEN** a call comes while a song plays, then ends
- **THEN** the song pauses, in the app and on the lock screen, then goes on from there
