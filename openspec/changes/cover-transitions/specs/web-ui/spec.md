## ADDED Requirements

### Requirement: Full-screen player song transitions
When the song changes in the open full-screen music player and its cover differs, the cover SHALL slide out about 20 px while fading out and the new one SHALL slide in about 20 px while fading in, following the queue's direction: going forward (Next, a song's end, a later song picked) the old one leaves to the left and the new one comes from the right; going back, the opposite. The blurred cover behind SHALL cross-fade once the new one has loaded, and the artwork's colours SHALL ease over the same time. A cover brought in by a drag SHALL NOT slide again. Under reduced motion everything SHALL change at once.

#### Scenario: Next
- **WHEN** someone presses Next and the next song has another cover
- **THEN** the cover leaves to the left as the new one comes in from the right, both fading, and the background and colours cross-fade

#### Scenario: Previous
- **WHEN** someone presses Previous and that song has another cover
- **THEN** the cover leaves to the right as the new one comes in from the left

#### Scenario: Next from the last song with Repeat all
- **WHEN** Next wraps from the last song to the first
- **THEN** the covers move as for any Next

#### Scenario: Same album
- **WHEN** the next song has the same cover
- **THEN** the cover and the background stay still
