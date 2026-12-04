## ADDED Requirements

### Requirement: Device storage
In the native app (desktop, iOS, Android), offline copies SHALL be stored as files in the app's own data folder, limited only by the disk's free space, and downloaded by the app itself, resuming from the bytes already held. The page SHALL get no general filesystem access: only keeping, measuring and removing files in that folder, by plain names (no path separators, no `..`).

#### Scenario: A movie bigger than the web view's quota
- **WHEN** a person keeps a 40 GB movie offline in the desktop app, with 100 GB free on the disk
- **THEN** it downloads whole into the app's data folder, and the Offline page shows the space used and the disk's free space

#### Scenario: A name that leaves the folder
- **WHEN** the page asks to keep, read or remove `../secrets`
- **THEN** the app refuses, and touches no file

### Requirement: Local media server
The native app SHALL serve its offline files to its own player over HTTP on `127.0.0.1` only, with byte ranges (`206 Partial Content`) and the media type the page names. Each request SHALL carry a secret chosen at each launch. Requests without it are refused (`403`), and so are names outside the offline folder.

#### Scenario: Seeking in a local copy
- **WHEN** the player asks for `bytes=1000-` of a kept file
- **THEN** the server answers `206` with that range and the file's length

#### Scenario: Another app on the computer
- **WHEN** a request reaches the local server without the launch's secret
- **THEN** it gets `403` and no file content

### Requirement: Playing kept titles from the device
A title with a ready copy on the device SHALL always play from that copy, through the app's local media server, online or not; no server session starts.

#### Scenario: An album kept, with the server reachable
- **WHEN** a person plays a track kept offline while the server can be reached
- **THEN** it plays from the device, and the server sees no playback session

### Requirement: Music kept as its original file
Music SHALL be kept as its original file, whatever its format (FLAC at any bit depth and sample rate, MP3, AAC, ALAC, Ogg, WAV…), and never converted. The local media server SHALL serve it with its media type: the one the page names, else the one its first bytes show.

#### Scenario: A 24-bit/96 kHz FLAC
- **WHEN** a person keeps an album of 24-bit/96 kHz FLAC files on a device whose player says it can't play FLAC
- **THEN** the device downloads the FLAC files themselves, byte for byte, and the local server serves them as `audio/flac`

### Requirement: Switching on connection loss
While a title plays from the server (its copy became ready on the device only after it started), losing the connection SHALL move playback to the device's copy at the same position, keeping it playing or paused, with no error shown. A connection is lost when:
- the device reports going offline;
- the player reports a network error;
- playback stalls for more than 3 seconds while the server can't be reached.

Progress made after the switch SHALL be kept and sent as progress made offline.

#### Scenario: Through a tunnel
- **WHEN** a movie plays from the server, its copy finishes downloading meanwhile, and at 41:10 the network drops
- **THEN** playback goes on from the device's copy at about 41:10, without stopping on an error

### Requirement: Phone apps
The Lithium app for iOS and Android phones SHALL be the same app as the desktop one (the web UI in Tauri), with the same device storage, local media server and switching. Audio SHALL keep playing, from either source, while the phone is locked or another app is in front.

#### Scenario: Offline on a phone
- **WHEN** a person in airplane mode opens the phone app and plays an album kept offline
- **THEN** it plays from the phone's storage, including with the screen locked
