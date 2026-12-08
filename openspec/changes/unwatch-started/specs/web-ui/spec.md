# Spec Delta

## MODIFIED Requirements

### Requirement: Item menus
Tiles, album track rows and queue entries SHALL have a menu of what can be done with them. The same actions SHALL also sit behind their "⋯" where one is shown. The menu SHALL open:
- by right-click, at the pointer;
- by a long press of 500 ms, anchored to the item: a finger, or Enter, Space (on buttons) or a remote's OK held;
- with the ContextMenu key or Shift+F10.

A short press SHALL keep the item's own action, run on release, and key auto-repeat SHALL be ignored. A long touch SHALL NOT also open the item, select text or show the system callout. Esc SHALL close the menu and give focus back to the item.

The actions are:
- music and videos: Play, Shuffle (artists and albums), Play next, Add to queue, Go to album / artist; videos (clips) also Mark watched and Mark unwatched, as films;
- films and shows: Play or Resume, Play from the beginning, Mark watched (until watched), Mark unwatched (once watched or started: it also forgets the resume position), Go to season / show, and Fix match for admins;
- Discover tiles: Open, and Request to add.

#### Scenario: Held OK on a tile
- **WHEN** a person holds Enter on a focused tile for half a second
- **THEN** its menu opens and the tile isn't opened

#### Scenario: Long touch
- **WHEN** a person touches a tile and holds
- **THEN** its menu opens, and lifting the finger doesn't open the tile

#### Scenario: Forgetting a started film
- **WHEN** a person opens the menu of a film they stopped halfway and chooses Mark unwatched
- **THEN** the film is unwatched with no resume position, and leaves Continue watching
