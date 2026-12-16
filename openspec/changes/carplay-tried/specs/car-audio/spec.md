## ADDED Requirements

### Requirement: CarPlay without the phone's screen
Opened from CarPlay, the iPhone app SHALL list and play music while Lithium isn't open on the phone, the phone is locked, or it shows another app. Opening Lithium on the phone SHALL show the same page, still playing.

#### Scenario: The app is closed
- **WHEN** the driver opens Lithium on the car's screen and picks an album, with the app closed on the phone
- **THEN** the lists show and the album plays

### Requirement: The car's player
The car's player SHALL show the playing song's title, artist and album, follow every song of the queue, and have play, pause, next, previous and Shuffle. Shuffle SHALL show whether it's on, and SHALL be absent for a radio or a single title.

#### Scenario: Songs of one album
- **WHEN** a song of an album ends
- **THEN** the car's player shows the next one's title

#### Scenario: Shuffle
- **WHEN** the driver presses Shuffle
- **THEN** the rest of the queue is shuffled and the button shows it's on

### Requirement: Failures on the car's screen
A list that can't be read SHALL say why and offer "Try again" on CarPlay. A pick that can't play SHALL say why.

#### Scenario: Not signed in
- **WHEN** the app has no server
- **THEN** CarPlay shows "Sign in to a server in Lithium on your phone." and "Try again"

### Requirement: Covers and the sign-in
Covers in CarPlay's lists SHALL load from servers that ask for a sign-in. The server's token SHALL only be sent to that server's own address.

#### Scenario: A cover from another site
- **WHEN** a title's cover is on another site
- **THEN** it's read without the token
