## ADDED Requirements

### Requirement: Select several items
The web UI SHALL let a person select several items on a library page, on search results, and among an artist's albums or a show's seasons, and apply one action to all of them. Only the actions that fit every selected item SHALL be offered.

#### Scenario: Selecting with the mouse and the keyboard
- **WHEN** the person presses **Select** (or Ctrl/⌘-clicks a tile)
- **THEN** each tile becomes a check box that Enter or a click ticks instead of opening it, Shift-click ticks every tile between the last one ticked and this one, and a bar says how many are selected

#### Scenario: Actions that fit the selection
- **WHEN** films are selected
- **THEN** the bar offers Add to playlist…, Favorites, Save for later, Mark watched when one isn't watched and Mark unwatched when one is, and to admins Monitor, Refresh metadata and Fix match…; it offers no Play for films and no watched marks for music

#### Scenario: An action on all of them
- **WHEN** the person presses an action in the bar
- **THEN** it is applied to every selected item, a note says how many it was done to and which failed, and selecting ends

#### Scenario: Fix match on several titles
- **WHEN** an admin presses Fix match… with several films or shows selected
- **THEN** the Fix match dialog walks them one by one ("1 of 3"), Shift+Enter skipping one
