## ADDED Requirements

### Requirement: Playback that recovers by itself
The web player SHALL keep playing what it has buffered when the server can't be reached, show "Reconnecting…" only while it has nothing left to play, retry with a growing delay (1 s up to 30 s), resume as soon as the server answers again (without waiting for the next retry), and reopen a session the server no longer knows at the same position, as many times as needed. It SHALL show an error only after 5 minutes without the server, and SHALL try the copy kept on the device first. Only a decode error, never a network one, SHALL switch direct play to a conversion.

#### Scenario: A tunnel
- **WHEN** the server can't be reached for 90 s mid-play, longer than the buffer
- **THEN** playback stops on "Reconnecting…" and goes on by itself within seconds of the server answering, with no error shown

#### Scenario: The session is gone
- **WHEN** the server forgets the session while playing
- **THEN** the player reopens one at the same position without converting a file it played directly

### Requirement: Buffer for a lost connection
Converted playback SHALL load up to 10 minutes ahead, within 150 MB on phones and TVs and 600 MB elsewhere. A paused player SHALL keep its session alive.

#### Scenario: A long pause
- **WHEN** a title is paused for 100 s and played again
- **THEN** it plays on from where it was without an error

### Requirement: Quality follows the connection
When the quality is Auto and playback stalls twice within 30 s, or once for over 4 s, while the server answers, the player SHALL reopen at a lower quality that fits the measured speed, at the same position, and say "Lower quality while the connection is slow". After 2 minutes of steady play it SHALL step one quality up when the speed allows. A quality chosen by hand SHALL never change by itself.

#### Scenario: A 1 Mb/s link
- **WHEN** a converted title plays at Auto over a 1 Mb/s link
- **THEN** the quality lowers and playback goes on

### Requirement: Music that never stops
The music player SHALL hold the current and the next song whole in memory when they play directly and weigh under 50 MB, so a lost connection doesn't interrupt them; a song that can't be played after the recovery above SHALL be skipped with a message, and the queue SHALL go on.

#### Scenario: A tunnel across a song change
- **WHEN** the server can't be reached for 20 s across the end of a song
- **THEN** the next song starts on time

### Requirement: Progress is never lost
Progress the server couldn't take (unreachable, no answer within 15 s, or a 5xx) SHALL be queued on the device and sent as soon as the server answers again, at the latest within the next sync. A server out of reach SHALL be asked again every 10 s, so its return is noticed with no network event; sending queued progress SHALL not wait behind the rest of the offline sync, and SHALL never send the same play twice.

#### Scenario: Progress after a tunnel
- **WHEN** a kept title plays while the server is unreachable and the server comes back
- **THEN** the position reaches the server within 30 s
