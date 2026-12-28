## ADDED Requirements

### Requirement: A lost stream is replaced before it runs out
When the server answers that it no longer has a stream (`404` or `410`), the read-ahead cache of the Apple TV and iPhone apps SHALL stop asking for it and go on serving what it holds. The app SHALL open a new stream at the position when 15 seconds or less are held, unless they reach the end. The Android TV player SHALL open the stream again where it was when the connection or the server fails, for as long as the other players keep trying, instead of showing an error.

#### Scenario: The server restarted mid-film
- **WHEN** the server restarts under a film still being converted, with several minutes held on the Apple TV
- **THEN** the film plays those minutes, and goes on from a new stream

### Requirement: Playing after coming back to the app
The read-ahead cache SHALL be checked when the app comes back to the front and before each converted film, and SHALL listen again, on the same port when it can, if the system closed it. Back in the app, the Apple TV player SHALL open the stream again at the same position, paused as it was, if it ended meanwhile.

#### Scenario: Away for a while
- **WHEN** a person leaves the Apple TV app during a film, comes back and presses Play
- **THEN** the film plays from where it was

### Requirement: Streams that never play aren't opened in a loop
After a stream that never played, a player SHALL wait before opening another (1 s, 2 s, 4 s, up to 30 s), and after two in a row SHALL read from the server directly instead of through the read-ahead cache.

#### Scenario: The cache doesn't answer
- **WHEN** the cache can't serve a film
- **THEN** the film plays from the server directly within a few seconds

### Requirement: Skips stay in a finished stream
In Apple's player (Apple TV, iPhone, Safari), a skip inside a stream whose conversion is finished SHALL move in that stream; while it's still converted, it SHALL start a new one at the target.

#### Scenario: 30 seconds ahead
- **WHEN** a person skips ahead in a film whose conversion is finished
- **THEN** it moves without a new session

### Requirement: Files the system deletes are loaded again
When the system deleted files of the read-ahead cache, the cache SHALL stop counting them as held and SHALL load them again from the server when the player asks.

#### Scenario: The TV wants the room
- **WHEN** tvOS deletes the cache's files while a film plays
- **THEN** the film plays on without a wait to speak of

### Requirement: A stuck player is opened again in seconds
An Apple TV film that waits for data SHALL be opened again at the same position after 3 seconds when the device holds what comes next, and after 8 seconds when it doesn't. After two waits with the data held, the stream SHALL come from the server directly. The wait's report SHALL say how many files the cache failed to give, and how long ago the player last asked for one.

#### Scenario: The player stops reading
- **WHEN** the player waits although minutes are held on the device
- **THEN** the film plays on from a new stream after about 3 seconds

### Requirement: A frozen picture is a wait
When an Apple TV film should play and its clock stands still for 1.5 seconds, the player SHALL treat it as a wait for data (the spinner, and the stream opened again as above), whether or not Apple's player says it waits. A skip under way SHALL keep the position asked for, so that a stream opened again meanwhile starts there.

#### Scenario: A skip whose data never comes
- **WHEN** a person skips and the cache no longer answers
- **THEN** the film plays from where they skipped to within a few seconds, instead of staying on a still picture

### Requirement: A film opened before its conversion is finished plays to its end
Apple's player stops loading such a stream once it has been open for as long as the last unfinished playlist it got. The read-ahead cache of the Apple TV and iPhone apps SHALL give it the whole playlist once without its end before giving the end, so that a film played without a pause never reaches that point.

#### Scenario: Watched in one go
- **WHEN** a film whose conversion takes a minute is watched from start to end on the Apple TV
- **THEN** it never waits for data

### Requirement: Long pauses don't stop a film
The Apple TV and iPhone apps SHALL open a finished stream again, in the same session and at the same position, before Apple's player stops loading it. The Apple TV app SHALL do so during the first pause of 3 seconds or more after the conversion, without a spinner.

#### Scenario: A pause longer than the film
- **WHEN** a person pauses a film for longer than it lasts, and presses Play
- **THEN** it plays on from there to its end, without a wait
