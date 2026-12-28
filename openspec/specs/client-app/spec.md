# client-app Specification

## Purpose
TBD - created by archiving change add-client-app. Update Purpose after archive.

## Requirements

### Requirement: Connect and sign in
The app SHALL ask for the server's address on first start, check that a Lithium server answers there, and remember it. It SHALL then sign in with a username and password and keep the token, returning to sign-in when the server refuses it.

#### Scenario: Wrong address
- **WHEN** the address doesn't answer as a Lithium server
- **THEN** the app says so and doesn't save it

### Requirement: Profiles
After sign-in, the app SHALL offer the profile picker: the signed-in user, plus others with a PIN, entered on an on-screen PIN pad.

#### Scenario: Switch with PIN
- **WHEN** a person picks their profile and enters the right PIN
- **THEN** the app continues as them

### Requirement: Home, library and detail
The app SHALL show:
- **Home:** Continue watching, then each library as a shelf of posters.
- **Library:** a poster grid.
- **Detail:** artwork, overview, play or resume, seasons and episodes, and watched state.

#### Scenario: Resume
- **WHEN** a movie was stopped halfway
- **THEN** it appears in Continue watching, and its detail page offers to resume

### Requirement: Player
The app SHALL play through a server playback session with this platform's capabilities. It SHALL start at the saved position, report progress, and let the viewer pick audio and subtitles.

#### Scenario: Converted when needed
- **WHEN** a file can't play directly on the device
- **THEN** the server converts it and the app plays the HLS stream

### Requirement: TV input
Every screen SHALL be usable with a D-pad alone, with a visible focus indicator, and Back SHALL go up one level.

#### Scenario: D-pad only
- **WHEN** a person uses only arrows, select and back
- **THEN** they can go from home to playing an episode and back

### Requirement: Splash screen
Every app SHALL open on the animated Lithium logo, muted, 250 px and centered on black (the animation's own ground, so nothing is blended): its first frame for 1 s, then the animation to its end, then a quick fade out; it SHALL stay until the app shows its first page if that comes later, and no longer than 8 s. Under reduced motion it SHALL stay on the first frame and go as soon as the app is ready. It SHALL never take the focus. Each native launch screen SHALL show the same first frame at the same size. The desktop's secondary windows (tray, voice) SHALL open without it.

#### Scenario: Quick start
- **WHEN** the app is ready before the animation ends
- **THEN** the splash goes at the animation's end

#### Scenario: Slow start
- **WHEN** the app is ready after the animation ends
- **THEN** the splash stays on the last frame until the app is ready, 8 s at most

#### Scenario: The video doesn't play
- **WHEN** the video fails to load
- **THEN** the splash goes as soon as the app is ready

### Requirement: A closed player lets go of its requests
When a player closes or changes track, the app SHALL stop its requests for subtitles and their timing, and a closed video SHALL stop asking for its stream.

#### Scenario: Another film at once
- **WHEN** a person closes a film while its subtitles are still being read, and starts another
- **THEN** nothing is asked for the first any more, and the second starts without waiting for it
