## ADDED Requirements

### Requirement: The server's own channels
Admins SHALL manage channels of the server itself (Telegram, Discord, Slack, Email, ntfy, Webhook; not "This device") in Server → Settings → Notifications. Each SHALL carry only the notifications chosen for it among new in libraries, new episodes, request available, new request, download done, download failed, server problem and update available, and only about the libraries chosen for it (every library by default). A new channel SHALL carry new in libraries, new episodes and request available. Only admins SHALL list or change them, and their secrets SHALL never be returned.

#### Scenario: A scan in a public channel
- **WHEN** a scan adds titles to Movies and a server channel carries new in libraries
- **THEN** that channel gets "N new in Movies" once, and each person's channels still get it as they chose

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

### Requirement: Nothing personal on server channels
Notices for given people (request accepted or declined, shared with you, and the personal copies of new episodes and request available) SHALL never reach a server channel. Server channels SHALL get a public version instead: new episodes once per show whatever the number of followers, and "Now available · Title" once per title, without who asked.

#### Scenario: A new episode with two followers
- **WHEN** a new episode of a show two people follow arrives
- **THEN** each follower is told once, and a server channel carrying new episodes is told once

#### Scenario: A request arrives
- **WHEN** a title someone requested arrives
- **THEN** server channels get "Now available" with the title, and not the requester's name
