## MODIFIED Requirements

### Requirement: Music and video in one queue
A queue SHALL hold songs and videos together: songs play in the bar along the bottom, videos in the full-screen player, and when one ends the next plays in its own player. Closing a video SHALL keep the queue. Where videos play inside the app's page, the closed video SHALL keep playing in a small picture at the left of the bar, with its title, play/pause and next; activating the picture or the title SHALL open the full player again at the same moment, and when the video ends the queue's next video SHALL play in the same small player. Where videos play in a native player (the Android app) or on Apple TV, closing SHALL pause the video and show the bar with Play.

#### Scenario: Videos in a row
- **WHEN** a library of two videos is played
- **THEN** the first plays full screen, then the second

#### Scenario: Closed, still playing
- **WHEN** a person closes a video playing from the queue in the web app
- **THEN** the bar shows it playing in a small picture with its title, and its time goes on

#### Scenario: Back to full screen
- **WHEN** the person then activates the small picture or the title
- **THEN** the full player opens with the same video, where it had got to
