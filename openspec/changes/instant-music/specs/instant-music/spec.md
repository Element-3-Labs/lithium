# Spec Delta

## Purpose
Makes changing song immediate, and lets people blend songs with a crossfade they choose per device.

## ADDED Requirements

### Requirement: The next song is ready
While a song plays, the music player SHALL prepare the queue's next song: its playback session started and its opening buffered. It SHALL be replaced when the next song changes, and released (session stopped) when not used. Next, and the end of a song, SHALL start the prepared song at once.

#### Scenario: Next
- **WHEN** a song has played a few seconds and the person presses Next
- **THEN** the next song sounds within a fraction of a second, without a new request to start it

### Requirement: Songs start fast
Starting a song's playback SHALL NOT look for external subtitles, and SHALL NOT check the file on its share when its media info is already known; a file found missing when read SHALL ask for its library to be scanned.

#### Scenario: A song on a network share
- **WHEN** a song kept on an SMB share starts
- **THEN** its playback starts without listing its folder

### Requirement: Crossfade
A person SHALL be able to set, per device, a crossfade of 0 (off) to 12 seconds, and "Not within an album" (on by default). With a crossfade, a song's last seconds SHALL fade out while the next fades in, over the chosen time (at most half of either song). Songs of the same album SHALL play gapless when the switch is on. Skipping by hand SHALL cut at once.

#### Scenario: Two albums
- **WHEN** crossfade is 6 s and a song ends into a song of another album
- **THEN** both play together for 6 s, the first fading out and the second in

#### Scenario: One album
- **WHEN** crossfade is 6 s, "Not within an album" is on, and a song ends into the album's next song
- **THEN** the next starts the moment the first ends, with no fade and no silence
