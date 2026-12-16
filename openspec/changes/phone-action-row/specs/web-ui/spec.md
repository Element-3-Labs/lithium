## ADDED Requirements

### Requirement: Page buttons on phones
On a phone, a page's main buttons (a playlist's, a title's) SHALL be 3 at most and fill the width of each line they take. Every other action SHALL be in the "⋯" menu, which SHALL sit at the right of the last button's line, never alone on a line.

#### Scenario: A playlist
- **WHEN** the person opens a playlist they keep offline, on a phone
- **THEN** Play and Shuffle fill the first line, and its offline state and the "⋯" the second

#### Scenario: A movie in progress
- **WHEN** the person opens a movie they started, on a phone
- **THEN** "Resume from …" and the "⋯" share one line across the width
- **AND** "Keep offline" and "Play on…" are in the menu

### Requirement: Titles in lists on phones
In a list on a phone, marks (Offline, Stream, Watched) SHALL be icons named for screen readers, and every row SHALL show its title, cut short with an ellipsis when it's too long.

#### Scenario: A playlist kept offline
- **WHEN** every song of a playlist is kept on the phone
- **THEN** each row shows its song's title, with the mark, the length and the artist under it
