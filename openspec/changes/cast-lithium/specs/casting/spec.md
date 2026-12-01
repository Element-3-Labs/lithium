## Purpose

Lets a person send a movie, episode or video from the device in their hand to any Lithium screen at home, and control it from there, with the playback counted for them.

## ADDED Requirements

### Requirement: Receivers
A device SHALL be a receiver while it is connected to the server's event stream and has announced itself (see `server-api`).
- The TV apps (Android TV, Google TV, Fire TV, Samsung, LG, Xbox, Apple TV) and the desktop app SHALL announce themselves by default.
- A browser SHALL announce itself only when "Allow casting to this screen" is on for it. This setting is remembered on the device and off by default.
- Each receiver is named by its device's session name, which the person can change.

`GET /api/v1/cast/receivers` SHALL list, for a **local** account, the receivers whose device sessions belong to local accounts of the server, the caller's own included. Each entry has its id (its device session), name, kind (`tv`, `desktop` or `browser`), whether it is the caller's own device, and what it is playing when it was cast to. For a remote (friend) account the list SHALL be empty. A receiver SHALL leave the list within 60 seconds of losing its connection.

#### Scenario: The living-room TV
- **WHEN** the Android TV app, signed in as Alex, is open, and Sam (another local account) asks for receivers on their phone
- **THEN** the list holds "Living room TV" (kind `tv`)

#### Scenario: A friend
- **WHEN** a friend signed in with a remote account asks for receivers
- **THEN** the list is empty

#### Scenario: Gone
- **WHEN** the TV app is closed
- **THEN** within 60 seconds it is no longer listed

### Requirement: Play on another screen
`POST /api/v1/cast/{receiver}/play` with an item (a movie, episode or video) and an optional start position, audio track and subtitle track SHALL start that item on the receiver for the caller. The caller must be able to see the item (library access and age limit), and the receiver must be listed for them; otherwise the request SHALL respond `404`. Remote accounts SHALL get `403`.

The server SHALL send the receiver a targeted `cast.play` event with the item, the start, the tracks, the caller's name, and a grant valid for 10 minutes. The receiver SHALL start a playback session with that grant and its own capabilities (`POST /api/v1/cast/grants/{grant}/playback`). That session SHALL run **as the caller**: their access, age limit and audio language apply, and the progress, watched state and play history the receiver reports SHALL be the caller's, not the receiver's account.

The receiver SHALL open its player full screen, showing "Cast from <caller's device>" for a few seconds. Casting to a receiver that is playing something cast earlier SHALL replace it.

#### Scenario: Cast a movie to the TV
- **WHEN** Sam chooses "Play on Living room TV" on a movie they were watching at 40 minutes
- **THEN** the TV starts the movie at 40 minutes, and when Sam stops it at 70 minutes, Sam's progress (not Alex's) is at 70 minutes

#### Scenario: Not for a kid
- **WHEN** a profile limited to age 12 casts a movie rated 16
- **THEN** the server responds `404`, and nothing plays on the TV

### Requirement: The remote
While a title plays on a receiver for a caller:
- the receiver SHALL report its state (`PUT /api/v1/cast/state`: the item, position, duration, paused, the audio and subtitle tracks with the chosen ones, and volume) at least every 2 seconds, and on every change;
- the server SHALL send it to the caster's device as a targeted `cast.state` event.

`POST /api/v1/cast/{receiver}/control` SHALL accept, from the person who cast to it, `play`, `pause`, `seek` (seconds), `audio` (track), `subtitle` (track or none), `volume` (0–1) and `stop`, sent to the receiver as a targeted `cast.control` event. The receiver SHALL apply it and report its new state. Another account's control SHALL be refused with `403`.

The sender SHALL show a remote bar while casting: the title and poster, the receiver's name, position and seek bar, play/pause, audio and subtitles, volume and Stop. It SHALL follow the reported state. When no state arrives for 15 seconds, it SHALL say the screen isn't answering, and offer to stop. Stop SHALL end the playback on the receiver and close the bar. Everything SHALL work with a D-pad and keyboard.

#### Scenario: Pause from the phone
- **WHEN** Sam presses pause on the remote bar
- **THEN** the TV pauses, and the bar shows it paused within 2 seconds

#### Scenario: Subtitles from the phone
- **WHEN** Sam picks English subtitles on the remote bar
- **THEN** the TV shows English subtitles

#### Scenario: Someone else's cast
- **WHEN** Robin (another local account) sends pause to the TV that Sam cast to
- **THEN** the server responds `403`

### Requirement: Play on… in the web UI
The player's controls and the header of a movie's, episode's or video's page SHALL offer **Play on…** whenever the household has a receiver other than this device. The picker SHALL list the receivers by name with their kind, mark the one already playing it, and play on the chosen one:
- from the title page, at the title's resume position;
- from the player, at its current position. The local player then stops and the remote bar takes over.

Settings SHALL offer "Allow casting to this screen" (on in the TV and desktop apps, off in browsers) and the screen's name.

#### Scenario: From the player
- **WHEN** someone watching on their laptop picks "Play on… Living room TV" at 12:30
- **THEN** the laptop's player closes, the TV plays from 12:30, and the laptop shows the remote bar
