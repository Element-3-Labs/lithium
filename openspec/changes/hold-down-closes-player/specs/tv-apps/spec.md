## MODIFIED Requirements

### Requirement: Apple TV holding Down reaches the music bar
Holding Down on the Siri Remote SHALL move focus to the music bar's Play/Pause when music is in the bar, except in the video player, the full-screen music player, the queue sheet and dialogs. In the full-screen music player, holding Down SHALL close it instead. Left and Right SHALL stay inside the music bar.

#### Scenario: From a page
- **WHEN** a song plays and the person holds Down on a library page
- **THEN** focus lands on the bar's Play/Pause, and stays there for as long as Down is held

#### Scenario: Every hold, whatever its length
- **WHEN** the person holds Down for one, two or three seconds, with the Siri Remote's clickpad or its ring
- **THEN** each hold acts once, and focus ends on the bar's Play/Pause each time

#### Scenario: Not in the full player
- **WHEN** the full-screen player is open and the person holds Down
- **THEN** the full-screen player closes, and focus does not jump to the bar
