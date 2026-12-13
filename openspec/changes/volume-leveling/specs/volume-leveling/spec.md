## ADDED Requirements

### Requirement: Loudness measuring
The server SHALL measure the integrated loudness (LUFS) and true peak (dBTP) of every song file's first audio stream with an EBU R128 meter, newest first, in a background job shown on the Jobs page as "Measuring loudness", which waits while anything plays and can be paused. A file that can't be measured SHALL be recorded as such and not retried at every pass. The job SHALL run at startup and after each library scan.

An album's loudness SHALL be the energy mean of its measured songs' loudness, weighted by their length; its peak, the highest of theirs.

#### Scenario: A quiet and a loud song
- **WHEN** a library scan adds a quiet song and a loud one
- **THEN** once the job has run, the quiet one has a positive `track_gain` and the loud one a negative one

### Requirement: Leveling gains
Each song SHALL carry `track_gain` and `album_gain` (dB, null until measured): what brings it, or its album, to −18 LUFS, lowered so its peak stays under −1 dBTP, and at most +20 dB. Subsonic songs SHALL carry OpenSubsonic `replayGain` (gains in dB, peaks as linear factors).

#### Scenario: A song not measured yet
- **WHEN** a song was just added
- **THEN** its gains are null and it plays as it is

### Requirement: The person's choice
Each person SHALL choose, in Settings → Playback → Volume leveling, between Auto (the default), Each song, Each album and Off. The choice SHALL be kept on the server with their equalizer, so all their devices follow it.

Auto SHALL use the album gain while the song before or after it in the queue is from its album, in track order, and the song's own gain otherwise. Each album SHALL fall back to the song's gain for a song without an album gain.

#### Scenario: Default
- **WHEN** a person never chose
- **THEN** Volume leveling shows Auto

#### Scenario: Kept
- **WHEN** a person picks Each song and reloads the page
- **THEN** Each song is still chosen

### Requirement: Applying the gain
An app SHALL apply the gain where it can (a Web Audio preamp; a player's volume for a cut) and otherwise send it as the playback request's `gain_db` (−40 to +20 dB). A non-zero `gain_db` SHALL convert the song with that volume change, with the reason "Converted to level its volume."; the equalizer's curve, if any, SHALL take it in its preamp.

#### Scenario: In the browser
- **WHEN** a measured song plays in Chrome with the equalizer off
- **THEN** it plays through Web Audio with its gain

#### Scenario: A device that can't apply it
- **WHEN** a playback request for a song the device plays as it is carries `gain_db`
- **THEN** the song is converted, and the session's reasons say it levels its volume
