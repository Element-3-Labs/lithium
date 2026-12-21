## ADDED Requirements

### Requirement: Crossfade between videos
The person SHALL be able to set a crossfade between videos, from 0 (Off, the default) to 12 seconds, kept and synced like the crossfade between songs. When a queued video is followed by another queued video, the app SHALL start the next video's sound that many seconds before the first ends (never more than half of either), rising from silence while the first one's falls; the first video's picture SHALL stay until its end, then the next video SHALL show at the point its sound reached. Where the device can't play two videos at once, the setting SHALL say so and videos SHALL follow each other as without it.

#### Scenario: Clips back to back
- **WHEN** a 4 s crossfade is set and the queue plays two clips
- **THEN** in the first clip's last 4 s both sound, only the first one shows, and at its end the second one shows about 4 s in

#### Scenario: Off
- **WHEN** the crossfade between videos is Off
- **THEN** one video plays at a time

#### Scenario: A TV's browser
- **WHEN** the Playback settings open in a smart TV's browser
- **THEN** the crossfade between videos says it isn't available on this device
