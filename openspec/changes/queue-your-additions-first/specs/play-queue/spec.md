## MODIFIED Requirements

### Requirement: Play next and Add to queue
A song, an album, an artist or a video SHALL offer Play next, which inserts its tracks or videos right after what plays, and Add to queue, which inserts them after the person's other additions (made with Play next or Add to queue) that follow what plays, before the tracks the queue goes on with by itself (the rest of an album, artist or playlist, a radio's or a path's tracks). An empty queue SHALL start playing them. Tracks the queue adds by itself (a radio's refills, a "sounds like" path) SHALL go at its end.

#### Scenario: Play next
- **WHEN** a person chooses Play next on a song while another plays
- **THEN** that song plays after the current one, before the rest of the queue

#### Scenario: Add to queue plays before the rest of the album
- **WHEN** track 1 of an album plays, the person chooses Play next on song A, then Add to queue on song B
- **THEN** the queue is track 1, A, B, then the album's track 2, 3 and on

### Requirement: Queue panel
A queue panel on the right SHALL list the queue with the current entry marked. It SHALL be opened from the player's queue button or the Q key (not while typing). Above the person's additions right after the current entry it SHALL show the heading "Next in queue", and above the tracks the queue goes on with by itself "Then, from <name>" ("Next, from <name>" when there are no additions), where the name is the radio's, else the album all of them share, else their shared artist; with no shared name the heading is "Then" or "Next". It SHALL let a person:
- play any entry;
- reorder entries by dragging, with Move up and Move down buttons, and with Alt+↑ / Alt+↓ (focus following the entry);
- remove one entry, or several after selecting them;
- clear what comes after the current entry.

Removing the current entry SHALL play the one after it.

#### Scenario: Reorder with the keyboard
- **WHEN** a person presses Alt+↓ on an entry
- **THEN** it moves one place down and keeps focus

#### Scenario: The two parts of what comes next
- **WHEN** an album plays and the person added two songs
- **THEN** the panel shows them under "Next in queue", and the album's next tracks under "Then, from <album>"
