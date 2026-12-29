## MODIFIED Requirements

### Requirement: Full-screen player song transitions
When the song changes in the open full-screen music player and its cover differs, the cover SHALL slide out about 20 px while fading out and the new one SHALL slide in about 20 px while fading in, following the queue's direction: going forward (Next, a song's end, a later song picked) the old one leaves to the left and the new one comes from the right; going back, the opposite. Both SHALL wait until the new pictures can be drawn (800 ms at most), the old cover staying meanwhile, so that an empty cover never slides in. The player SHALL stay open and in place from one song to the next, even while the next song's details load. The blurred cover behind SHALL slide about 100 px the same way while cross-fading, and SHALL cover the whole window throughout, with no edge showing; the artwork's colours SHALL ease over the same time. A cover brought in by a drag SHALL NOT slide again; the blurred cover behind still SHALL. Under reduced motion everything SHALL change at once.

#### Scenario: Next
- **WHEN** someone presses Next and the next song has another cover
- **THEN** the cover leaves to the left as the new one comes in from the right, both fading, the background slides and cross-fades the same way, and the colours ease

#### Scenario: Previous
- **WHEN** someone presses Previous and that song has another cover
- **THEN** the cover leaves to the right as the new one comes in from the left

#### Scenario: Next from the last song with Repeat all
- **WHEN** Next wraps from the last song to the first
- **THEN** the covers move as for any Next

#### Scenario: Same album
- **WHEN** the next song has the same cover
- **THEN** the cover and the background stay still

#### Scenario: The background covers the window
- **WHEN** the background slides, on a phone or a wide window
- **THEN** no edge of it shows

#### Scenario: Skipping faster than songs load
- **WHEN** someone presses Next several times before the next songs' details and covers have loaded
- **THEN** the player stays on screen with the new song's name, and its cover slides in once it has loaded
