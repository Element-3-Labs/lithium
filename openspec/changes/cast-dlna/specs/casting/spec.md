## ADDED Requirements

### Requirement: DLNA renderers are receivers
While discovery is on (the default), the server SHALL search its local network for UPnP/DLNA media renderers that offer AVTransport, at start and every 5 minutes, and SHALL listen for their announcements. A renderer SHALL be listed in `GET /api/v1/cast/receivers` with kind `dlna`, its friendly name, and an id that never equals a device session id, for local accounts only. A renderer that leaves the network (a `byebye` announcement, or no answer to two searches in a row) SHALL leave the list. With discovery off, no search SHALL be sent and no renderer listed.

#### Scenario: A Samsung TV
- **WHEN** a Samsung TV named "[TV] Living room" is on the network
- **THEN** a local account's receivers list holds "[TV] Living room" with kind `dlna`

#### Scenario: Discovery off
- **WHEN** the server runs with discovery off
- **THEN** it sends no SSDP search and lists no DLNA renderer

### Requirement: Playing on a DLNA renderer
`POST /api/v1/cast/{receiver}/play` to a DLNA renderer SHALL keep the checks of casting to a Lithium screen (local caller, visible item, `404` otherwise; `403` for remote accounts). The server SHALL then:
- open a playback session for the caster with a TV profile: MP4 or MPEG-TS, H.264, AAC/AC-3/MP3, stereo or 5.1, and at most 1080p unless the renderer declares more;
- set it on the renderer with title metadata (`SetAVTransportURI`) and start it (`Play`) from the start position;
- read the position and state every second while it plays;
- save the caster's progress every 10 seconds and on pause or stop;
- send `cast.state` to the caster's device as for Lithium screens.

The renderer fetches the stream from the server's LAN address. When the renderer refuses the stream, `play` SHALL respond `502` with the renderer's own reason, and nothing SHALL keep running on the server. A renderer that stops answering for 3 polls in a row SHALL end the cast (a final `cast.state` with `stopped`).

#### Scenario: Movie on an LG TV
- **WHEN** Sam casts a movie at 40:00 to the LG TV
- **THEN** the TV plays it from 40:00, Sam's remote bar follows its position, and Sam's progress moves on

#### Scenario: The TV refuses the file
- **WHEN** the TV answers the play request with a UPnP error
- **THEN** Sam sees that the TV couldn't play it, with the TV's reason, and nothing keeps running on the server

### Requirement: Controlling a DLNA renderer
`POST /api/v1/cast/{receiver}/control` to a DLNA renderer SHALL apply `play`, `pause`, `seek` (seconds), `volume` (0–1) and `stop`, by the caster only (`403` otherwise). For a conversion, `seek` SHALL restart the stream at the new position. `subtitle` and `audio` SHALL restart the stream with the new choice, subtitles burned into the picture. `stop` SHALL stop the renderer, save the caster's progress, and end the session.

#### Scenario: Pause from the phone
- **WHEN** Sam pauses the cast to the LG TV from the remote bar
- **THEN** the TV pauses, and the bar shows it paused within 2 seconds

#### Scenario: Subtitles
- **WHEN** Sam picks English subtitles while a cast to the TV plays at 12:00
- **THEN** the TV plays again from about 12:00 with English subtitles in the picture
