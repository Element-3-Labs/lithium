## ADDED Requirements

### Requirement: Apple TV app works with the remote alone
Every screen of the Apple TV app SHALL be usable with the Siri Remote's arrows, select and Menu, and the keyboard SHALL open only when a field is selected.

#### Scenario: Up from any poster
- **WHEN** a poster in any column of a shelf has the focus and Up is pressed
- **THEN** the focus moves to the shelf or the header above

#### Scenario: First launch
- **WHEN** the app opens on the connect screen
- **THEN** the screen and its explanation show, with the focus on the address field, and its keyboard opens on select

### Requirement: Apple TV pages show progress after playback
Leaving the player SHALL save the position before the page underneath reloads, so the title page offers Resume and home lists the title under Continue watching.

#### Scenario: Back from the player
- **WHEN** a movie has played for a few seconds and Menu is pressed
- **THEN** its page shows "Resume from …", and home then shows it under Continue watching

### Requirement: Apple TV e2e script
An e2e script SHALL drive the Apple TV app in the tvOS simulator through Appium, against the e2e fixture or a real server, and SHALL leave a real server's data as it found it.

#### Scenario: Against a real server
- **WHEN** the script runs with a real server's address and account
- **THEN** it picks the first movie and show from that server, and restores the movie's progress when it ends
