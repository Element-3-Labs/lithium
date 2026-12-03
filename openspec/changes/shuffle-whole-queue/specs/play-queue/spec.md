## MODIFIED Requirements

### Requirement: Repeat and shuffle
The player and the panel SHALL offer Repeat (off, the whole queue, this one) and Shuffle the queue. Shuffle SHALL put the current entry first, where it keeps playing, followed by every other entry of the queue, those already played included, in a random order; Unshuffle SHALL bring back the order from before it, with the current entry at its place and entries added since then at the end. At the end of an entry, Repeat one SHALL play it again, Repeat all SHALL go on from the start after the last one, and off SHALL stop after the last one.

#### Scenario: Repeat one
- **WHEN** Repeat is set to this one and the song ends
- **THEN** the same song starts again

#### Scenario: Shuffle mid-album
- **WHEN** the third song of a five-song album plays and Shuffle is chosen
- **THEN** the third song is first in the queue and keeps playing, and the other four, the first two included, follow in a random order
