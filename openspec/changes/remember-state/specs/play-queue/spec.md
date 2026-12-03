## ADDED Requirements

### Requirement: Remembered state
The client SHALL keep, per device and as chosen in Settings ("Remember on this device", each on by default): the play queue, where its song was, the page the app was on (apps only), where each page was scrolled for Back and Forward, and whether the queue panel was open.

#### Scenario: The song comes back where it was
- **WHEN** a song plays at 1:20 and the app restarts
- **THEN** the music bar shows that song paused at 1:20, and Play resumes there

#### Scenario: Turned off
- **WHEN** "Where the song was" is off and the app restarts
- **THEN** the song comes back at its start

#### Scenario: Back to where the page was
- **WHEN** a person scrolls a page, opens a title and goes back
- **THEN** the page returns to where it was scrolled, once its content has loaded
