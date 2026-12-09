# speakers Specification

## Purpose
TBD - created by archiving change speakers. Update Purpose after archive.

## Requirements

### Requirement: Music plays as music on a renderer
A track cast to a DLNA renderer SHALL play as its file when the renderer declares its format (FLAC, MP3, AAC/M4A, WAV, Ogg/Opus), with the MIME type the renderer declared; otherwise the server SHALL convert it to a FLAC stream, or MP3 when the renderer doesn't declare FLAC. Its metadata SHALL be a `musicTrack` with title, artist, album, an album cover URL the renderer can read without signing in, and the duration, all XML-escaped.

#### Scenario: A FLAC speaker gets a FLAC file
- **WHEN** a person casts a FLAC track to a renderer that declares `audio/flac`
- **THEN** the renderer gets the file itself as `audio/flac`, with the track's artist, album and cover

#### Scenario: An MP3-only speaker
- **WHEN** a person casts a FLAC track to a renderer that only declares `audio/mpeg`
- **THEN** the renderer gets an MP3 stream as `audio/mpeg`

#### Scenario: Names with markup
- **WHEN** the album is called "Rock & <Roll>"
- **THEN** the metadata carries it escaped

### Requirement: A queue on the renderer
Casting music to a DLNA renderer SHALL send the queue (its tracks in order and the one to start with). The server SHALL play the next track when one ends (the renderer stops within 5 seconds of its end), SHALL end the cast when the renderer stops earlier or the queue is done, and SHALL NOT take `TRANSITIONING` as an end. Next, Previous and a jump to a place in the queue SHALL work from the remote. The state sent to the caster SHALL name the track playing and its place in the queue. Each track that plays to its end SHALL be saved as the caster's progress.

#### Scenario: A track ends
- **WHEN** the speaker stops at the end of the first of three tracks
- **THEN** the second plays, the remote shows it, and the first counts as played

#### Scenario: Next from the remote
- **WHEN** the person presses Next
- **THEN** the speaker plays the next track of the queue

#### Scenario: Transitioning
- **WHEN** the speaker reports `TRANSITIONING` for a few seconds
- **THEN** the cast goes on

#### Scenario: Stopped from the speaker's own app
- **WHEN** the speaker stops in the middle of a track
- **THEN** the cast ends and the remote bar closes

### Requirement: Sonos groups
A Sonos group SHALL be listed once, named after its rooms ("Sonos · Living room + Kitchen"), and SHALL play on its coordinator. A speaker grouped under another one SHALL NOT be listed on its own.

#### Scenario: Two rooms grouped
- **WHEN** Living room and Kitchen are grouped, Living room leading
- **THEN** "Play on…" lists "Sonos · Living room + Kitchen" once, and playing there talks to the Living room speaker

### Requirement: Speakers and TVs
A renderer that declares no video format, or a Sonos, SHALL be a receiver of kind `speaker`, shown as "Speaker" with a speaker icon; other renderers SHALL stay "Smart TV". Video SHALL NOT be sent to a speaker: "Play on…" for a video doesn't list speakers, and the server refuses it with a clear message.

#### Scenario: A movie and a speaker
- **WHEN** a person asks the server to play a movie on a speaker
- **THEN** it is refused, saying the speaker plays music only

### Requirement: Casting from the music bar
The music bar SHALL offer "Play on…" for DLNA receivers. Picking one SHALL hand it the queue and the place in it, stop the music here, and show the remote bar with the track playing, Previous, Next and the queue, all reachable with the keyboard or a remote.

#### Scenario: An album to a speaker
- **WHEN** a person plays an album, opens "Play on…" in the music bar and picks a speaker
- **THEN** the remote bar shows the first track on that speaker, and Next shows the second
