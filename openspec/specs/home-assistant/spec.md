# home-assistant Specification

## Purpose
Home Assistant follows and controls a person's open Lithium apps and the server's speakers, as media players, through an API token of the `control` scope.

## Requirements

### Requirement: Control tokens follow their person's apps live
An API token whose scope is `control`, `manage` or `full`, of a local account, SHALL receive `app.report` (`{"id", "report"}`) on the event WebSocket each time one of that person's open apps reports, and with `report` null when the app closes. A `read` token SHALL NOT receive it, and no token SHALL receive another person's `app.report`, whatever its scope or its owner's role.

#### Scenario: A control token hears the person's app
- **WHEN** a `control` token's event connection is open and the person's desktop app reports a song
- **THEN** the connection gets `app.report` with that app's id and report, and gets it again with `report` null when the app closes

#### Scenario: A read token hears nothing
- **WHEN** a `read` token of the same person has its event connection open
- **THEN** it gets no `app.report`

#### Scenario: Another person's apps don't leak
- **WHEN** Sam's `control` token has its event connection open and the owner's app reports
- **THEN** Sam's connection gets no `app.report`, and Sam's `GET /apps` and commands don't reach the owner's app

#### Scenario: One of two connections closes
- **WHEN** a token has two event connections and one closes
- **THEN** the other still gets the person's `app.report`s

### Requirement: Radios play on apps from a play command
An app's `play` command SHALL play a radio library's station live, or start a radio's music, when it is the only item sent; any other item that is neither a song nor a video SHALL be refused with "None of these can play here".

#### Scenario: Home Assistant plays a station
- **WHEN** a `control` token sends `{"type": "play", "items": ["s-<key>-<station id>"]}` to an open app
- **THEN** the app plays that station live in its bar

### Requirement: Home Assistant integration
The Lithium custom integration SHALL add a server from its address and an API token, checking both against the server: an address where no Lithium server answers SHALL say so, an unknown, revoked or expired token SHALL say so, and a `read` token SHALL be refused as look-only. It SHALL show each open app of the token's person as a media player, added when the app opens and removed when it closes, with what plays (title, artist, album, cover, position, duration, volume) updated from `app.report` pushes, and the event connection reopened after it drops (apps unavailable meanwhile); a token that stops working (revoked or expired) SHALL make Home Assistant ask for a new one. Its controls SHALL send the app's commands (play, pause, stop, next, previous, seek, volume), and an app's refusal SHALL be shown as an error with the app's message. Each DLNA TV or speaker of the server SHALL be a media player too. Its media browser SHALL list music libraries, radio libraries (on apps only) and playlists, and play them on an app (a queue of at most 500 songs, or a station or radio alone) or on a speaker (a queue of its songs).

#### Scenario: Adding a server
- **WHEN** the person enters the server's address and an Everyday use token
- **THEN** the server is added under its name, and a second time it is refused as already added

#### Scenario: Wrong token or address
- **WHEN** the token is unknown, or only looks, or nothing answers at the address
- **THEN** the form says which, and nothing is added

#### Scenario: What plays, live
- **WHEN** the TV app reports that a song is paused
- **THEN** its media player is paused with the song's title, artist, album, cover, position, duration and volume

#### Scenario: Playing an album on an app
- **WHEN** the person plays an album from the media browser on the TV app
- **THEN** the app gets a `play` command with the album's songs as `s-<server key>-<id>` references, from the first

#### Scenario: Playing a playlist on a speaker
- **WHEN** the person plays a playlist on a Sonos group
- **THEN** the server gets `POST /cast/{receiver}/play` with the first song and the songs as its queue
