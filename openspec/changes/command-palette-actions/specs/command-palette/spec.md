## ADDED Requirements

### Requirement: Commands for what's open
The palette SHALL list first, under a group named after what's open, the commands of the page or player in use. They are all listed before typing, and filtered like the rest while typing.
- **On a title page:**
  - "Play <title>" and "Shuffle <title>" for artists and albums;
  - "Resume <title> from <time>", "Play <title> from the beginning" or "Play <title>" for movies, episodes and videos;
  - "Play <next episode>" for shows;
  - "Play next", "Add to queue", "Add to Favorites"/"Remove from Favorites", "Save for later", "Add to playlist…" where the title allows them;
  - "Mark watched"/"Mark unwatched", "Play on…" (when another screen is available), and "Download · <size>" (when the person can download);
  - for administrators: "Fix match…", "Fill in missing info", "Replace all info", "Change rating…" and "Scan <library>".
- **While music is queued:** "Next track", "Previous track", "Repeat: <next mode>", "Shuffle on"/"off", "Clear queue", "Show queue", and "Go to <album or title>".
- **In the full-screen video player:**
  - an "Audio: <track>" for each audio track, "Subtitles: Off" and each subtitle track, and each quality;
  - "Skip intro"/"Skip credits" while offered, and "Next episode" when there is one;
  - "Play on…", "Full screen" and "Stream info".

  The palette SHALL open over the player and give focus back to it.

Commands that have a keyboard shortcut SHALL show it.

#### Scenario: On an album
- **WHEN** someone on the "Origin of Symmetry" page opens the palette and presses Enter on "Shuffle Origin of Symmetry"
- **THEN** the album's tracks play in random order in the music bar

#### Scenario: In the player
- **WHEN** someone watching a film opens the palette and chooses "Subtitles: Off"
- **THEN** the subtitles stop, the palette closes, and the player has focus

### Requirement: Actions on a result
On a title row, → (or Tab) SHALL list that title's actions, the same as its "⋯" menu:
- play or resume, shuffle, play next, add to queue;
- Favorites, Later, add to playlist;
- mark watched, go to its parent, and download.

A header "‹ <title>" SHALL head them, and ← or Esc SHALL go back to the results. Enter SHALL run an action. Rows that have actions SHALL show it.

#### Scenario: Queue from a result
- **WHEN** someone types "orig", presses → on "Origin of Symmetry" and Enter on "Add to queue"
- **THEN** its tracks are added to the queue, without leaving the page

### Requirement: Verb commands
When the text starts with `play next`, `play`, `shuffle`, `queue`, `resume`, `watch`, `download`, `request` or `open`, followed by a space and a title, the palette SHALL list as first rows that action applied to the matching titles ("Play Muse", "Shuffle Origin of Symmetry"), and Enter SHALL run it. Titles that can't take the action SHALL be left out: shuffle is for collections, request is for titles not in a library.

#### Scenario: From anywhere
- **WHEN** someone on Home types "play muse" and presses Enter
- **THEN** Muse plays in the music bar

### Requirement: Deeper results
`GET /api/v1/search/everything?q=&limit=` SHALL return, for the caller:
- **`items`:** matching titles of every kind they can see (top-level first, then albums, tracks, seasons and episodes). Each has a `context` line: the artist and album for a track, the artist for an album, the show and the episode code (`S02E03`) for an episode.
- **`people`:** matching people who appear in at least one title the caller can see.

Library access and age limits SHALL apply as for search. The palette SHALL show them in the groups Titles, Albums & tracks, Episodes and People.

#### Scenario: An episode by name
- **WHEN** someone types "ozymandias"
- **THEN** the episode is listed with "Breaking Bad · S05E14"

#### Scenario: Not for a kid
- **WHEN** a profile limited to age 12 searches a title rated 16
- **THEN** neither the title nor its episodes or tracks are returned

### Requirement: More places
The palette SHALL also offer:
- **Library views:** for each library, "Unwatched <library>" (not for music), "Recently added <library>" and "<library> by rating", each opening the library page with that view.
- **Requests:** for people allowed to ask, once at least 3 letters are typed, "Request <title> (<year>)" for catalog titles not in a library. It opens the request dialog.
- **Switching:** "Switch to <server>" when several servers are added, and "Switch to <name>" for each profile this device can switch to. The latter opens the profile switcher on that profile.

#### Scenario: Unwatched movies
- **WHEN** someone chooses "Unwatched Movies"
- **THEN** the Movies library opens filtered to unwatched titles
