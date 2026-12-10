# playlists Specification

## Purpose
TBD - created by archiving change playlists. Update Purpose after archive.

## Requirements

### Requirement: Playlists
A person SHALL be able to create playlists on a server, name and describe them, and delete their own. A playlist SHALL hold items of that server only. It SHALL accept any kind of media unless its owner limits it to some of music, movies, episodes and video clips.

#### Scenario: A music-only playlist
- **WHEN** someone adds a movie to a playlist limited to music
- **THEN** the server refuses it with `422` and the playlist is unchanged

### Requirement: Adding to a playlist
Adding an album or artist SHALL add its tracks, and a show or season its episodes, in order. Items already in the playlist SHALL be skipped. Only items the adder can see SHALL be added. "Add to playlist…" SHALL be offered in every item's menu and SHALL list only the playlists that take the item and where the person may add.

#### Scenario: An album added twice
- **WHEN** an album of two tracks is added to a playlist, then added again
- **THEN** the first add adds 2 items and the second adds none

### Requirement: Sharing by role
The owner (and members who may manage) SHALL be able to share a playlist with people on the server, each with a role: View plays it; Add also adds; Edit also removes and reorders; Manage also renames and shares. Only the owner SHALL change what kinds it takes or delete it. The owner's role SHALL not change and the owner SHALL not leave it; any other member SHALL be able to leave. A playlist SHALL look missing (`404`) to people it isn't shared with.

#### Scenario: Add but not remove
- **WHEN** a member with the Add role adds a track, then tries to remove one
- **THEN** the track is added and the removal is refused with `403`

### Requirement: What each person sees
Every member SHALL see only the entries they may see (their libraries and age limit), whoever added them. Each entry SHALL show who added it and when. Items others added since a member last opened the playlist SHALL count as new for that member until they open it.

#### Scenario: New for the owner
- **WHEN** a member adds a track and the owner then lists their playlists
- **THEN** that playlist shows 1 new item for the owner, and none after the owner opens it

### Requirement: Quick access and playing
Pinned playlists SHALL be listed in the sidebar, Favorites and Later first, with a quiet mark when something is new. A Playlists page SHALL show every playlist as a cover with search and Mine / Shared with me. A playlist SHALL play or shuffle in the queue, and members with the Edit role SHALL reorder it by drag and drop, Alt+↑/↓ or its menu.

#### Scenario: Reordered by drag
- **WHEN** someone with the Edit role drags the second entry above the first
- **THEN** it stays first after a reload, for everyone

### Requirement: Favorites and Later
Each person SHALL have a Favorites and a Later playlist on each server, made the first time they're asked for, taking any media. They SHALL NOT be shared, renamed or deleted (`409`), and SHALL be listed first. Movie, episode and clip pages SHALL have Favorite and Later toggles, and track, movie, episode and clip menus SHALL add to or remove from them.

#### Scenario: Made once
- **WHEN** a person asks for their Later playlist twice
- **THEN** both answers are the same playlist

### Requirement: Later empties itself
When a person finishes a title (watched past the end threshold, or a track played to the end) or marks it watched, it SHALL leave their Later playlist, unless they chose to keep finished titles there.

#### Scenario: Watched
- **WHEN** a movie in someone's Later is watched to the end
- **THEN** it is no longer in their Later

### Requirement: Smart playlists
A playlist SHALL be able to be defined by rules — kinds, library, genres, year range, added within N days, not watched yet, minimum rating, maximum length, order and a count of at most 500 — instead of what people add. Its contents SHALL be worked out when read, for each person as they may see the media, and every value from the rules SHALL be bound into the query, never written into it. Adding, removing or reordering SHALL be refused (`409`). Members with the Edit role SHALL change its rules; renaming stays the managers'. Invalid rules SHALL be refused (`400`).

#### Scenario: Unwatched films
- **WHEN** a smart playlist takes movies not watched yet, and one of them is watched
- **THEN** the playlist no longer lists it

#### Scenario: A genre that looks like SQL
- **WHEN** the rules ask for the genre `x') OR 1=1 --`
- **THEN** nothing matches

### Requirement: Editing rules with a live answer
The rule editor SHALL show how many titles match and the first ones as the rules change, and a smart playlist's page SHALL show its rules.

#### Scenario: Live count
- **WHEN** someone sets a smart playlist's rules to movies not watched yet
- **THEN** the editor says how many titles match before it is saved

### Requirement: A playlist's backdrop
The playlist page SHALL show, faded behind it, the picture of the entry focused or hovered, else of the entry playing: a song its album's cover, a video its backdrop, else its poster. With neither, it SHALL show none.

#### Scenario: Hovering a song
- **WHEN** a person hovers a song on a playlist page
- **THEN** its album's cover shows behind the page, and goes when the pointer leaves

#### Scenario: A song playing
- **WHEN** a song of the playlist plays and no row is hovered or focused
- **THEN** its album's cover shows behind the page
