## MODIFIED Requirements

### Requirement: Apple TV holding Down reaches the music bar
Holding Down on the Siri Remote SHALL move focus to the music bar's Play/Pause when music is in the bar, except in the video player, the full-screen music player, the queue sheet, dialogs and the sidebar. Left and Right SHALL stay inside the music bar.

#### Scenario: From a page
- **WHEN** a song plays and the person holds Down on a library page
- **THEN** focus lands on the bar's Play/Pause

#### Scenario: Not in the full player
- **WHEN** the full-screen player is open and the person holds Down
- **THEN** focus stays in the full-screen player

## ADDED Requirements

### Requirement: Holding Down in the sidebar jumps a section
With the keyboard or a remote (the web app, its TV apps and Apple TV), holding Down with the focus in the sidebar SHALL move it to the first playlist (Favorites; the Playlists heading when the playlists are closed) from anywhere above the playlists, and to the profile menu from the playlists or below them. From the profile menu it SHALL do nothing. In the sidebar it SHALL never go to the music bar.

#### Scenario: To the playlists
- **WHEN** the focus is on Home in the sidebar and the person holds Down
- **THEN** the focus lands on Favorites

#### Scenario: To the profile menu
- **WHEN** the focus is on a playlist in the sidebar and the person holds Down
- **THEN** the focus lands on the profile menu, not on the music bar
