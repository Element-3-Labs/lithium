## ADDED Requirements

### Requirement: Subtitle timing
A subtitle track SHALL be able to carry a timing: an offset (milliseconds, positive shows cues later) and a speed. The timing SHALL be stored per file and track (a downloaded subtitle, a file next to the video by its name, or an embedded stream by its index), be the same for everyone on the server, and be applied to every cue wherever the server serves that track, before the session's own start is taken off. A track without a timing SHALL be served as before.

Anyone who can play a file SHALL be able to set a track's offset, from a playback session of theirs, read it, and remove it. The timing SHALL say where it comes from: synced to the voices, set by hand, or a sync that found no match.

#### Scenario: Offset set by one viewer
- **WHEN** a viewer sets an English track's offset to +1.5 s
- **THEN** every cue of that track is served 1.5 s later, in this session and in any later session of anyone on the server

#### Scenario: Reset
- **WHEN** the timing is removed
- **THEN** the track is served as the file has it

#### Scenario: Someone else's session
- **WHEN** a user changes the timing through a session they didn't start
- **THEN** the server responds `404` and nothing changes

### Requirement: Sync to the voices
The server SHALL be able to match a text subtitle track to the film's audio: it SHALL look at where people speak in two short parts of the film only (from just before the first line, and near the end of a long film), find the offset (up to two minutes either way) and the speed (the same, or a usual frame-rate change such as 25 ↔ 23.976) that best line the cues up with the speech, and store them as the track's timing, marked as synced. When no match clearly stands out, it SHALL change nothing and say it couldn't match.

The sync SHALL run when a viewer chooses a subtitle file (downloaded or next to the video) that has no timing yet; a track with a timing, set by hand or synced or unmatched, SHALL keep it. It SHALL also run on request from a session's track, replacing any timing, and answer with the result. Only one sync SHALL run at a time.

#### Scenario: A subtitle made for another release
- **WHEN** a subtitle that runs 2.4 s early throughout is chosen for the first time
- **THEN** the track is served 2.4 s later (within 0.1 s), marked as synced

#### Scenario: Set by hand stays
- **WHEN** a track's offset was set by hand and the track is chosen again
- **THEN** it isn't synced again, and the offset set by hand stays

#### Scenario: Nothing to match
- **WHEN** the audio has no speech the cues line up with
- **THEN** the request answers that it couldn't match, and the track's timing is unchanged

### Requirement: Syncing notice
While the player syncs a chosen subtitle to the voices for longer than a moment, it SHALL say so at its top right ("Syncing subtitles to the voices…"), then show the outcome (the offset found, or that it couldn't match) for a few seconds. This SHALL hold in the web UI and in the Apple TV app.

#### Scenario: First choice of a downloaded subtitle
- **WHEN** a viewer chooses a downloaded subtitle that was never synced
- **THEN** the top right of the player says the subtitles are being synced, then the offset found

### Requirement: Subtitle timing in the player
While a text subtitle track is shown, the player's settings SHALL offer the track's timing: buttons to move the subtitles 0.1 s earlier or later, the current value with where it comes from (synced to the voices, or set by hand), "Sync to voices", and "Reset". A change SHALL show on screen within a second, without restarting playback. The controls SHALL work with a D-pad. This SHALL hold in the web UI (and every app built on it) and in the Apple TV app.

#### Scenario: Nudged later
- **WHEN** a viewer presses "later" five times
- **THEN** the cues show 0.5 s later, the setting reads "+0.5 s, set by hand", and it is kept for the next playback
