## MODIFIED Requirements

### Requirement: Music bar
Music SHALL play in a bar along the bottom of every page rather than in the full-screen player. The bar SHALL show the track's cover, title and album, with previous, play/pause, next, a seek bar with times, volume and close. It SHALL play the queue (see `play-queue`), and keep playing while the person moves between pages. Next to volume it SHALL offer Shuffle, Repeat and the queue panel. It SHALL NOT take focus or keys from the page, and pages SHALL leave room for it at their bottom. Video keeps the full-screen player.

#### Scenario: Keeps playing elsewhere
- **WHEN** a person plays a track and then opens Discover
- **THEN** the track keeps playing in the bar

#### Scenario: Next track
- **WHEN** a track ends and the album has another after it
- **THEN** the bar plays the next one

## ADDED Requirements

### Requirement: Item menus
Tiles, album track rows and queue entries SHALL have a menu of what can be done with them. The same actions SHALL also sit behind their "⋯" where one is shown. The menu SHALL open:
- by right-click, at the pointer;
- by a long press of 500 ms, anchored to the item: a finger, or Enter, Space (on buttons) or a remote's OK held;
- with the ContextMenu key or Shift+F10.

A short press SHALL keep the item's own action, run on release, and key auto-repeat SHALL be ignored. A long touch SHALL NOT also open the item, select text or show the system callout. Esc SHALL close the menu and give focus back to the item.

The actions are:
- music and videos: Play, Shuffle (artists and albums), Play next, Add to queue, Go to album / artist;
- films and shows: Play or Resume, Play from the beginning, Mark watched or unwatched, Go to season / show, and Fix match for admins;
- Discover tiles: Open, and Request to add.

#### Scenario: Held OK on a tile
- **WHEN** a person holds Enter on a focused tile for half a second
- **THEN** its menu opens and the tile isn't opened

#### Scenario: Long touch
- **WHEN** a person touches a tile and holds
- **THEN** its menu opens, and lifting the finger doesn't open the tile

### Requirement: One "⋯" per place
A title header, a row or a tile SHALL have at most one "⋯" button. The title header's "More actions" SHALL hold both the queue actions and the admin's info tools. A tile's "⋯" SHALL show on hover only, out of the tab order (keys use the long press or the menu key).

#### Scenario: Album header
- **WHEN** an admin opens an album
- **THEN** its header has exactly one "More actions" button
