## MODIFIED Requirements

### Requirement: Queue panel
A queue panel SHALL list the queue with the current entry marked. On wider screens and on TVs it SHALL be a panel along the right edge, full height, wider than the video player's Settings panel; on a phone it SHALL be a sheet rising from the bottom. It SHALL be opened from the player's queue button, the Q key (not while typing), or by holding Right for half a second while a song plays in the bar (outside a dialog or the full-screen player). It SHALL let a person:
- play any entry;
- reorder entries by dragging, with Move up and Move down buttons, and with Alt+↑ / Alt+↓ (focus following the entry);
- remove one entry, or several after selecting them;
- clear what comes after the current entry.

Removing the current entry SHALL play the one after it.

#### Scenario: Reorder with the keyboard
- **WHEN** a person presses Alt+↓ on an entry
- **THEN** it moves one place down and keeps focus

#### Scenario: Along the right edge
- **WHEN** the queue opens on a desktop or a TV
- **THEN** it is a full-height panel along the screen's right edge

#### Scenario: Holding Right
- **WHEN** a song plays in the bar and the person holds Right on a page
- **THEN** the queue opens; a short Right only moves focus

## ADDED Requirements

### Requirement: Holding Left reaches the sidebar
Holding Left for half a second SHALL move focus to the sidebar's first item (Home, or the item the person put first), from anywhere outside a dialog, the full-screen player and the queue. A short Left SHALL still move focus, and the held key's repeats SHALL not move it on meanwhile.

#### Scenario: From a row of tiles
- **WHEN** the person holds Left on a tile in the middle of a row
- **THEN** focus lands on the sidebar's Home
