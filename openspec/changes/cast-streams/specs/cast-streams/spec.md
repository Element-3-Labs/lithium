# Spec Delta

## Purpose
Lets a person send a title from a streaming library to another screen: a Lithium app, a DLNA renderer, a Chromecast or an AirPlay device. The server starts the title's torrent as it does for Play.

## ADDED Requirements

### Requirement: Streams can be cast
"Play on…" SHALL be offered for a streaming library's movie or episode that has a playable release. Sending it to any target SHALL start its stream on the server as Play does:
- the kept release first;
- then up to three releases, each given 60 seconds.

The target SHALL play the resulting playback session. A title without a release SHALL NOT offer the targets.

#### Scenario: To a Lithium TV app
- **WHEN** a person sends a streamed movie to the living room TV running Lithium
- **THEN** the TV shows "Finding a source…" then "Connecting to peers…", then plays the movie

#### Scenario: To a DLNA speaker or TV
- **WHEN** a person sends a streamed movie to a DLNA renderer
- **THEN** the server starts the stream, gives the renderer the session's local-network address, and the renderer plays it

#### Scenario: To Chromecast or AirPlay
- **WHEN** a person picks a Chromecast for a streamed movie
- **THEN** the browser gets a stream session of the title with local-network addresses and the Chromecast plays it

### Requirement: Progress on the caster's screen
While a cast stream starts, the target's row in "Play on…" SHALL show its step: "Finding a source…", "Connecting to peers…" or "Buffering…". If every release fails, it SHALL show why.

#### Scenario: Nobody seeds
- **WHEN** no release of the movie starts within its attempts
- **THEN** the row says the movie couldn't start and why, and nothing plays on the target

### Requirement: Seeks keep the release
A seek or a track change on a cast stream SHALL restart playback from the release already playing, without searching the indexers again.

#### Scenario: Seeking on a DLNA TV
- **WHEN** a person seeks a streamed movie playing on a DLNA TV
- **THEN** the TV continues from the new position with the same release

### Requirement: Poster of a streamed session
A streamed playback session's poster SHALL be its title's poster, for devices that show one.

#### Scenario: Chromecast poster
- **WHEN** a streamed movie plays on a Chromecast
- **THEN** the Chromecast shows the movie's poster while loading
