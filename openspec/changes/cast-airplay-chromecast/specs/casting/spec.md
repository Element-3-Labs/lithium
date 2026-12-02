## ADDED Requirements

### Requirement: The server's LAN address
`GET /api/v1/cast/lan` SHALL return, to a signed-in local account, the base URL at which devices on the local network reach the server (`http://<private IPv4>:<port>`), or `null` when the server has no private network address. A remote (friend) account SHALL get `null`.

#### Scenario: At home
- **WHEN** the server listens on port 8096 and its network interface has 192.168.1.20
- **THEN** the response is `{"url": "http://192.168.1.20:8096"}`

#### Scenario: No network
- **WHEN** the server has only a loopback or public address
- **THEN** the response is `{"url": null}`, and no AirPlay or Chromecast entry is offered

### Requirement: Sessions for a casting device
A playback session request SHALL accept a flag asking for absolute URLs on the LAN. The session's stream URL and every subtitle URL SHALL then start with the LAN base URL, so a device without a Lithium sign-in can fetch them. Without the flag, URLs SHALL stay relative, as today.

#### Scenario: A Chromecast session
- **WHEN** the web app opens a session for a Chromecast with LAN URLs asked
- **THEN** the session URL is like `http://192.168.1.20:8096/api/v1/playback/<id>/index.m3u8`, and its WebVTT subtitle URLs are absolute too

### Requirement: AirPlay
Where the browser offers AirPlay for video (Safari on macOS, iOS and iPadOS, and the macOS desktop app), and the server has a LAN address, "Play on…" SHALL list **AirPlay**. Choosing it SHALL open the system's AirPlay device picker. Once a device is chosen, the title SHALL play there from the chosen position, through a session with the Apple device's capabilities and LAN URLs. The remote bar SHALL then control it (play/pause, seek, volume, Stop) and show its position, and progress SHALL be saved for the person every 10 seconds and on pause or stop. Where AirPlay isn't offered, the entry SHALL be absent.

#### Scenario: Safari to an Apple TV
- **WHEN** someone in Safari on a Mac picks "Play on… AirPlay" on a movie and chooses "Living Room" in Apple's picker
- **THEN** the movie plays on the Apple TV, and the remote bar shows "On AirPlay" with its position

#### Scenario: Chrome
- **WHEN** the same page is open in Chrome
- **THEN** "Play on…" has no AirPlay entry

### Requirement: Chromecast
In Chrome (desktop and Android) and in the Android app, when the server has a LAN address and a Cast device is on the network, "Play on…" SHALL list **Chromecast**. Choosing it SHALL open the platform's Cast device picker; the title SHALL then load on the chosen device in Google's default media receiver from the chosen position, with the title and poster shown there. The session SHALL use Chromecast capabilities and LAN URLs, with the chosen subtitle track as WebVTT. The remote bar SHALL control it (play/pause, seek, audio and subtitle tracks the device reports, volume, Stop) and follow the device's state, and progress SHALL be saved for the person every 10 seconds and on pause or stop. Ending the Cast session from the system's own controls SHALL close the remote bar.

#### Scenario: Chrome to a Chromecast
- **WHEN** someone in Chrome picks "Play on… Chromecast" at 12:30 and chooses "Bedroom TV"
- **THEN** the TV shows the title and plays from 12:30, and the bar shows "On Bedroom TV"

#### Scenario: Subtitles
- **WHEN** they pick English subtitles on the bar
- **THEN** English subtitles show on the TV

#### Scenario: Stopped from the phone's notification
- **WHEN** the Cast session is stopped from Android's media notification
- **THEN** the remote bar closes, and the position at that moment is saved

### Requirement: One picker for every target
"Play on…" SHALL list Lithium screens first, then AirPlay and Chromecast when offered, each with its own icon and kind label, and SHALL be shown whenever at least one target is available. Every entry SHALL work with a D-pad and keyboard.

#### Scenario: Only a Chromecast at home
- **WHEN** no Lithium screen accepts casting and Chrome sees a Chromecast
- **THEN** "Play on…" is shown and lists only Chromecast
