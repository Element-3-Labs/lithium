## ADDED Requirements

### Requirement: Apple TV holding Down reaches the music bar
Holding Down on the Siri Remote SHALL move focus to the music bar's Play/Pause when music is in the bar, except in the video player, the full-screen music player, the queue sheet and dialogs. Left and Right SHALL stay inside the music bar.

#### Scenario: From a page
- **WHEN** a song plays and the person holds Down on a library page
- **THEN** focus lands on the bar's Play/Pause

#### Scenario: Not in the full player
- **WHEN** the full-screen player is open and the person holds Down
- **THEN** focus stays in the full-screen player

### Requirement: Apple TV scrubber adjusting
While a scrubber (video, music bar, full-screen player, cast bar) is being adjusted, Left and Right SHALL move its handle and never move focus to a neighbouring control; a swipe on the remote's touch surface SHALL move the handle with the finger, the seek applying 800 ms after the last movement. In the video player, the controls SHALL stay shown while the scrubber is adjusted, and every focus move or press SHALL count as activity that restarts their hiding delay.

#### Scenario: Adjusting the music bar's scrubber
- **WHEN** the person presses OK on the bar's scrubber, then Right three times
- **THEN** the handle moves 30 seconds ahead, focus stays on the scrubber, and the song plays from there 800 ms later

#### Scenario: Controls stay while moving around
- **WHEN** the video's controls show and the person moves focus between buttons for more than 3 seconds
- **THEN** the controls stay shown until 3 seconds after the last press

### Requirement: Apple TV skip bubble
In the video player, ⟲ 10 and ⟳ 30 (the buttons, Left/Right with the controls hidden, and Left/Right on the focused scrubber) SHALL show the web's skip bubble: "−10 s" on the left or "+30 s" on the right, with the time it lands on under it, adding up skips in the same direction made within 800 ms. With the controls hidden, a skip SHALL NOT show the controls; only Down (or OK, which also plays or pauses) SHALL show them. With the controls shown, Menu SHALL hide them instead of leaving the player.

#### Scenario: Menu hides the controls
- **WHEN** the controls show and the person presses Menu
- **THEN** the controls hide and the video goes on; Menu again leaves the player

#### Scenario: Two skips ahead
- **WHEN** the controls are hidden and the person clicks right twice quickly
- **THEN** a bubble on the right reads "+60 s" with the target time, the controls stay hidden, and playback continues from there

### Requirement: Apple TV music bar matches the web's
The bar's Play/Pause SHALL stay the same focusable button while a song loads (a spinner inside it), and keep focus when the next song starts. Focus on the song's title SHALL show the expand chevron over the cover. A store preview SHALL show the PREVIEW tag beside its title. The next songs of the queue SHALL be warmed on their server ahead of playing.

#### Scenario: Next song keeps focus
- **WHEN** Play/Pause is focused and the song ends
- **THEN** the next song plays with focus still on Play/Pause

### Requirement: Apple TV full-screen player matches the web's
The full-screen player's buttons SHALL be in the web's order: the queue's buttons (Shuffle, Repeat, Queue), Your other apps (when the person has another app open), Play on…, Sleep timer, Lyrics, About this song. Lyrics SHALL be offered for every library song; opened for a song without lyrics, they SHALL be fetched through the server, saying "Looking for lyrics…", then "No lyrics found for this song." or "Lyrics can’t be fetched right now." when none come.

#### Scenario: Lyrics fetched on demand
- **WHEN** the person opens Lyrics on a song with none stored
- **THEN** "Looking for lyrics…" shows, then the lyrics from LRCLIB, or "No lyrics found for this song."

### Requirement: Apple TV queue sheet focus
In the queue sheet, after Move up or Move down focus SHALL follow the moved song's same button; after Remove it SHALL go to the next row's Remove (the previous one's at the end).

#### Scenario: Moving a song twice
- **WHEN** the person presses Move down on a song, then OK again
- **THEN** the song moves down two places

### Requirement: Apple TV video player top bar and error screen
The video player's top bar SHALL have "Your other apps" (when the person has another app open), which leaves the player for that page. When a file can't play, the player SHALL show "This can’t play right now.", the reason, Try again (focused, starting it again where it was) and Back.

#### Scenario: A file that fails
- **WHEN** the stream fails to start
- **THEN** "This can’t play right now." shows with Try again focused and Back
