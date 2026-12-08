## ADDED Requirements

### Requirement: Subsonic endpoint
The server SHALL answer the Subsonic API (version 1.16.1, with `openSubsonic: true`) at `/rest/{method}`, with or without a `.view` suffix, by GET and by POST with a form body. Responses SHALL be XML unless `f=json`, wrapped in `subsonic-response` with `status`, `version`, `type` and `serverVersion`. Errors SHALL come with HTTP 200, `status="failed"` and Subsonic's codes: 10 missing parameter, 40 wrong username or password, 50 not allowed, 70 not found, 0 for anything else, including methods outside the supported set.

#### Scenario: Ping in XML and JSON
- **WHEN** a client calls `ping.view` with valid credentials, then again with `f=json`
- **THEN** it gets `<subsonic-response status="ok" version="1.16.1" …/>`, then `{"subsonic-response": {"status": "ok", …}}`

#### Scenario: An unsupported method
- **WHEN** a client calls `getPodcasts`
- **THEN** it gets a failed response with code 0

### Requirement: App passwords
Each local account SHALL be able to make one app password for music apps in Settings, shown once, stored encrypted, and turned off at any time; making a new one SHALL replace the old one. Clients SHALL sign in with the account's username and the app password, as `p` (plain or `enc:` hex) or as `t = md5(password + s)` with salt `s`. The account's own password SHALL never sign in to the Subsonic API. Remote accounts SHALL not make one. Failed sign-ins SHALL be throttled per username. The page SHALL show when the password was last used.

#### Scenario: Token sign-in
- **WHEN** a client sends `u`, `s` and `t = md5(apppassword + s)`
- **THEN** the call succeeds as that person

#### Scenario: Turned off
- **WHEN** the person turns the app password off and a client calls with it
- **THEN** the client gets code 40

#### Scenario: Too many failures
- **WHEN** a client sends wrong passwords many times in a row
- **THEN** further sign-ins are refused for a while, even with the right password

### Requirement: Browsing music
The API SHALL offer the music libraries the person can see as music folders, artists grouped by first letter (`getArtists`, `getIndexes`), an artist's albums, an album's songs, a song, directories, genres, album lists (random, newest, frequent, recent, alphabetical by name or artist, starred, highest, by year, by genre), random songs, songs by genre, starred items and searches (`search2`, `search3`; an empty query lists everything, paged). Nothing outside the person's libraries and limits SHALL appear.

#### Scenario: A library the person can't see
- **WHEN** a person without access to a music library lists artists or searches
- **THEN** none of that library's artists, albums or songs appear, and asking for one by id gives code 70

### Requirement: Playing music
`stream` and `download` SHALL serve the original file with range requests. `stream` SHALL convert to MP3, Opus or AAC with FFmpeg when asked for another format or a lower `maxBitRate`, and to AAC when FFmpeg can't encode the format asked. `getCoverArt` SHALL serve the picture shown in Lithium, resized with `size`. `getLyricsBySongId` and `getLyrics` SHALL serve the song's lyrics, synced when timed. `download` SHALL need the person's download permission.

#### Scenario: Converted stream
- **WHEN** a client streams a FLAC song with `format=mp3`
- **THEN** it gets `audio/mpeg` audio

### Requirement: The person's music data
`star`/`unstar` SHALL add to and remove from the person's Favorites; `setRating` SHALL set their rating (0 removes it); `scrobble` with `submission` true SHALL count a play; playlists SHALL be listed, read, created, changed and deleted with the person's playlist roles (smart playlists read-only); `savePlayQueue`/`getPlayQueue` SHALL keep one queue per person; `getUser` SHALL describe the person's own rights only.

#### Scenario: Starring a song
- **WHEN** a client stars a song, then asks for `getStarred2`
- **THEN** the song is listed, and it is in the person's Favorites in Lithium
