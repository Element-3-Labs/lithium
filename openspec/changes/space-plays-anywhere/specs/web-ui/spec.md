## ADDED Requirements

### Requirement: Space plays or pauses
Space SHALL play or pause what plays (on this device, cast, or in the app being controlled) wherever focus is, including on buttons, tabs, links and tiles, and in the full-screen player. It SHALL NOT scroll the page. Space SHALL stay with form fields (text fields, selects, switches, checkboxes, radios, sliders, listbox options, menu items), SHALL be ignored with a modifier key, and SHALL be left to an open dialog other than the full-screen player.

#### Scenario: Focus on a button
- **WHEN** a song plays and the person, having just clicked a button, presses Space
- **THEN** the song pauses and the button is not pressed

#### Scenario: After a restart
- **WHEN** the app reopens with the last song in the bar, paused, and the person presses Space
- **THEN** the song plays on from where it was

#### Scenario: Typing
- **WHEN** the person types a space in the search field
- **THEN** the field gets the space and playback carries on

## MODIFIED Requirements

### Requirement: Item menus
Tiles, album track rows and queue entries SHALL have a menu of what can be done with them. The same actions SHALL also sit behind their "⋯" where one is shown. The menu SHALL open:
- by right-click, at the pointer;
- by a long press of 500 ms, anchored to the item: a finger, or Enter or a remote’s OK held (Space plays or pauses);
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

