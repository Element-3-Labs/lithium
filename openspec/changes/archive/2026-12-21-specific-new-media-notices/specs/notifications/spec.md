## ADDED Requirements

### Requirement: New-media notices say the most specific thing they can
A new-media notice SHALL be worded from what it holds, the most specific way that fits:
- one show's new episodes: "1 new Friends episode" or "2 new Friends episodes", with their numbers ("S03E10, S03E11") as the text when all are known and there are at most 10;
- a new show or season that came with one episode SHALL be told as that episode;
- one kind of title, of one artist or show: "1 new System of a Down album" or "2 new Severance seasons", their names as the text;
- one kind of title: "2 new movies", "1 new show", "3 new albums", the titles as the text;
- otherwise: "N new in <library>", or "N new episodes" across several shows.

#### Scenario: One new episode
- **WHEN** episode 10 of season 3 of Friends, which was already there, arrives
- **THEN** its followers and the server's channels get "1 new Friends episode" with "S03E10"

#### Scenario: Two films
- **WHEN** a scan adds Predator and Godzilla to Movies
- **THEN** the notice says "2 new movies" with "Predator, Godzilla"

#### Scenario: A film and an album
- **WHEN** a notice holds a film and an album
- **THEN** it says "2 new in <library>"

### Requirement: An episode is told once
An episode told in the last 30 days SHALL NOT be told again when it is found again (its file replaced or moved), known by its show's title and year and its season and episode numbers.

#### Scenario: A file replaced
- **WHEN** an episode already told is downloaded again in better quality and its old file removed
- **THEN** no new notice is sent about it

## MODIFIED Requirements

### Requirement: Each person's list holds only what they may see and chose
A new-media notice SHALL list, for each person and channel, only the titles that person may see (library access, age limit, chosen languages, shown titles) and that the channel's filters keep. A notice with nothing left SHALL NOT be sent. Server channels SHALL list only shown titles that their filters keep.

#### Scenario: An age limit
- **WHEN** a scan adds a film rated 16 and one rated 6, and Sam's age limit is 12
- **THEN** Sam's notice says "1 new movie" and lists only the film rated 6

### Requirement: The server's own channels
Admins SHALL manage channels of the server itself (Telegram, Discord, Slack, Email, ntfy, Webhook; not "This device") in Server → Settings → Notifications. Each SHALL carry only the notifications chosen for it among new in libraries, new episodes, request available, new request, download done, download failed, server problem and update available, and only about the libraries chosen for it (every library by default). A new channel SHALL carry new in libraries, new episodes and request available. Only admins SHALL list or change them, and their secrets SHALL never be returned.

#### Scenario: A scan in a public channel
- **WHEN** a scan adds titles to Movies and a server channel carries new in libraries
- **THEN** that channel gets one notice about them ("2 new movies") once, and each person's channels still get it as they chose

#### Scenario: A library left out
- **WHEN** a server channel is limited to another library
- **THEN** it gets nothing about Movies

#### Scenario: Admin news only when switched on
- **WHEN** a download is imported
- **THEN** only server channels that carry download done get it

#### Scenario: Not an admin
- **WHEN** someone who isn't an admin asks for the server's channels
- **THEN** the server answers 403, and the Channels card isn't shown to them

#### Scenario: Turned off
- **WHEN** an admin turns a server channel off
- **THEN** nothing more is posted to it
