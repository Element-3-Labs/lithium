## ADDED Requirements

### Requirement: Finished streams survive a restart
When a session's conversion has finished successfully, the server SHALL keep the session across a stop, an update or a crash, and serve it at the same addresses once it runs again, until it has been idle as long as any finished session may be. A conversion cut short by the stop SHALL be deleted, and its session SHALL answer `404`. What the server keeps about a session SHALL NOT be served.

#### Scenario: An update during an episode
- **WHEN** the server restarts while a device plays an episode whose conversion was finished
- **THEN** the episode plays on from the same stream, with no new session

#### Scenario: Still converting
- **WHEN** the server restarts while a film is being converted
- **THEN** its session answers `404`, and the player opens a new one where it was

### Requirement: Subtitles around the position come first
A request for an embedded text track MAY give the position in the file (`at`). When the track hasn't been read yet, the server SHALL answer with the cues of the minutes around it and the header `x-lithium-partial: 1`, while the whole track is read; the player SHALL then ask for the whole. Without `at`, the whole track SHALL be answered, as before.

#### Scenario: A film on a slow NAS
- **WHEN** a person starts a film with embedded subtitles never shown before
- **THEN** the lines of the next minutes show without waiting for the whole file to be read, and the others follow

### Requirement: The next episode's subtitles are ready
When an episode's embedded track is shown, the server SHALL read the same track (language, forced or not) of the next episode in the background.

#### Scenario: The next episode
- **WHEN** an episode plays with subtitles
- **THEN** the next episode's are ready when it starts

### Requirement: A track's timing doesn't wait for its text
A track's timing SHALL be answered, set and reset without reading its text.

#### Scenario: Timing on a slow NAS
- **WHEN** a player asks for the timing of a track never read before
- **THEN** it is answered at once

### Requirement: Waits on a lost stream are logged
A wait reported for a session the server doesn't have SHALL answer `404` and still be logged as a warning, with its times and position only, at most one line a second.

#### Scenario: A spinner after a restart
- **WHEN** a player waited because the server had restarted, and reports it
- **THEN** the Logs page shows the wait

### Requirement: A network share that goes away is waited for
While a file on a network share is read, for a player or a conversion, the server SHALL connect again when the share's connection is lost, and SHALL go on from the same byte, for up to 3 minutes.

#### Scenario: The NAS restarts under a film
- **WHEN** the connection to the NAS drops for a few seconds while a film is converted
- **THEN** the conversion goes on where it was, and no part of the film is missing

### Requirement: A conversion cut short isn't the film's end
When a conversion stops because its file can't be read any more, its playlist SHALL stay without an end, and the stream SHALL NOT be kept as a finished one.

#### Scenario: The NAS stays away
- **WHEN** the file can't be read any more in the middle of a film
- **THEN** the player plays what was converted and opens the stream again where it stopped, instead of showing the film as finished

### Requirement: A film starts where it was asked to
A converted film SHALL start at the position asked, however long its first picture takes to come.

#### Scenario: A disk waking up
- **WHEN** the first picture takes longer than 3 seconds
- **THEN** the film starts at its beginning, not where the conversion got to

### Requirement: A cap holds the picture and the sound together
At a bitrate cap of 2 Mb/s or less, a converted film's sound SHALL be stereo at a rate that leaves the picture its share, and picture and sound together SHALL fit in the cap. The lowest choice SHALL be 0.5 Mb/s.

#### Scenario: A 5.1 film at 1 Mb/s
- **WHEN** a film with 5.1 sound is asked for at 1 Mb/s
- **THEN** its picture and its sound together stay below 1 Mb/s

### Requirement: The quality goes to what the connection carries
When the person left the quality on Auto and the connection can't keep up, the player SHALL choose the best quality the measured speed carries with room to spare, or the lowest when none fits; one step down when the speed is unknown.

#### Scenario: A 1 Mb/s line
- **WHEN** an 8 Mb/s film is played over a 1 Mb/s connection
- **THEN** within a minute it plays without stopping, from where it was asked to start
