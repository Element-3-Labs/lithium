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

### Requirement: Choosing the source
When a title is kept on the device, the player SHALL play:
- the device's copy, online or not, when it is the original file;
- the server's version while a server is reachable, when the device's copy is a conversion;
- the device's copy otherwise.

The offline manifest SHALL mark each converted copy (`copy: true`).

#### Scenario: An album kept as the original FLAC
- **WHEN** a person plays a track kept offline as its original file, with the server reachable
- **THEN** it plays from the device, and no server session starts

#### Scenario: A movie kept at 720p
- **WHEN** a person plays a movie kept as a 720p conversion, with the server reachable
- **THEN** it plays from the server at its full quality

### Requirement: Switching on connection loss
While a title plays from the server and a ready copy is on the device, losing the connection SHALL move playback to the device's copy at the same position, keeping it playing or paused, with no error shown. A connection is lost when:
- the device reports going offline;
- the player reports a network error;
- playback stalls for more than 3 seconds while the server can't be reached.

Progress made after the switch SHALL be kept and sent as progress made offline.

#### Scenario: Through a tunnel
- **WHEN** a movie kept at 720p plays from the server at 41:10 and the network drops
- **THEN** playback goes on from the device's copy at about 41:10, without stopping on an error

### Requirement: Phone apps
The Lithium app for iOS and Android phones SHALL be the same app as the desktop one (the web UI in Tauri), with the same device storage, local media server and switching. Audio SHALL keep playing, from either source, while the phone is locked or another app is in front.

#### Scenario: Offline on a phone
- **WHEN** a person in airplane mode opens the phone app and plays an album kept offline
- **THEN** it plays from the phone's storage, including with the screen locked
