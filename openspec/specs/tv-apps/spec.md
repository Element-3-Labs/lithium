# tv-apps Specification

## Purpose
The TV and console apps: thin platform shells that run the web UI build, and the Apple TV app that mirrors it natively.

## Requirements

### Requirement: One web UI on every web-capable platform
Android TV, Google TV, Fire TV, Samsung (Tizen), LG (webOS) and Xbox SHALL run the web UI build inside a thin platform app. The shell's own code SHALL be limited to:
- starting the web UI;
- mapping the remote's keys (arrows, select, back, play/pause);
- bridging native playback where the platform's web player can't play what the device can.

#### Scenario: Same screens
- **WHEN** a person opens a library on Android TV and in a browser in TV mode
- **THEN** they see the same screens, labels and navigation

#### Scenario: Back button
- **WHEN** a person presses the remote's Back key on a detail page
- **THEN** the app goes back one level, and exits only from the home screen

### Requirement: TV mode in app shells
In a TV app shell, the web UI SHALL start in TV mode (10-foot layout, D-pad navigation, visible focus) without any URL parameter.

#### Scenario: D-pad from launch
- **WHEN** the Fire TV app starts
- **THEN** the first focusable element is focused, and every screen works with the remote alone

### Requirement: Native playback on Android
On Android TV and Fire TV, video SHALL play in a native player (ExoPlayer) above the web UI:
- it SHALL report the device's real codec and HDR capabilities to the server;
- it SHALL start at the saved position and report progress;
- it SHALL return to the web UI when playback ends or Back is pressed.

#### Scenario: HEVC HDR on a 4K stick
- **WHEN** a Chromecast with Google TV plays a 4K HEVC HDR10 film
- **THEN** the server's decision is `direct` and the film plays without conversion

### Requirement: Apple TV app mirrors the web UI
The Apple TV app SHALL be a native app (no web view exists on tvOS). It SHALL use the same shared logic package as the web UI (API access, playback capabilities, formatting) and the same design tokens. Its screens SHALL match the web UI's TV mode in structure, labels and navigation.

#### Scenario: Same labels
- **WHEN** a feature's button reads "Play from beginning" in the web UI
- **THEN** the Apple TV app shows the same label in the same place

### Requirement: Apple TV text fields look like the web's
The Apple TV app's text fields SHALL be drawn like the web's inputs (a bordered box at the web's height, its placeholder muted, the focus ring when focused), not as tvOS's system field. Selecting one SHALL open the tvOS keyboard, where the person types or dictates. Search fields SHALL show the magnifier, and a field that can be cleared SHALL show a clear button inside its right end.

#### Scenario: Typing a server address
- **WHEN** the person selects the server address field on the connect screen
- **THEN** the tvOS keyboard opens, and once they're done the field shows what they typed in the web's box

#### Scenario: Clearing a search
- **WHEN** Discover has a search typed and the person selects the clear button in the field
- **THEN** the field empties and Discover's rows come back

### Requirement: Apple TV voice commands listen in place
"Speak a command" SHALL listen without leaving the page: from the sidebar's microphone or by holding Play/Pause, the keyboard opens for dictation and a pill at the top of the screen reads "Listening…". A short pause after the dictated words, or submitting, SHALL run the command; the pill SHALL then say what was heard and what was done, and disappear. Closing the keyboard with nothing said SHALL cancel.

#### Scenario: Holding Play/Pause
- **WHEN** the person holds Play/Pause and dictates "play some jazz"
- **THEN** the pill shows "Listening…", then the words heard and the result, and the command runs as the web's voice command would

### Requirement: Apple TV sidebar and person menu match the web's
The Apple TV sidebar SHALL draw its rows and focus ring unclipped and rounded as the web's, link its logo to Home, enter the Explore row at Search, show Requests when any server lets the person ask, scroll the page in front back to its top when its entry is chosen again, and show pinned playlists with their covers and their menu on a long press. The person menu SHALL list, in the web's order: About with the version, Request a feature, Declare an issue; Settings, Customize the sidebar, and "Your other apps" with their count (or "Controlling …" while controlling one); Switch profile when the account has other profiles. Closing it without choosing SHALL give the focus back to its button.

#### Scenario: Choosing the page in front
- **WHEN** the person has scrolled down a library and selects that library in the sidebar
- **THEN** the library scrolls back to its top

#### Scenario: The menu's order
- **WHEN** the person opens their menu
- **THEN** it lists About, Request a feature, Declare an issue, Settings, Customize the sidebar, then their other apps, as the web's TV mode does

### Requirement: Apple TV pages match the web's details
The Apple TV pages SHALL match the web's TV mode in these details: an artist page focuses Play; Up from a title's grid lands on its actions; the library toolbar stays on one line; playlist rows are the web's (number, play icon on focus, format, length); a title not in the libraries shows its backdrop, reads "Checking sources…" while Stream now adds it, and marks its tracks' previews; Requests offers a server choice when several servers let the person ask; the Calendar moves a week when the remote passes Sunday or Monday; notices appear at the top right, errors in the error tone; About lists the commit, build time and each signed-in server's version, with its links as QR codes.

#### Scenario: Passing Sunday
- **WHEN** the person presses Right on the Calendar's Sunday
- **THEN** the next week loads and the focus lands on its Monday

#### Scenario: An artist's Play
- **WHEN** the person opens an artist
- **THEN** Play has the focus, and selecting it plays the artist

### Requirement: Floating UI on TVs
The Floating UI setting SHALL be offered on TVs (the Apple TV app and the web UI's TV mode), on by default per device, and SHALL float the sidebar and the player bars, inset with rounded corners.

#### Scenario: Floating by default on a TV
- **WHEN** a TV opens the app without having changed the setting
- **THEN** the sidebar and the music bar stand off the screen's edges with rounded corners

### Requirement: Playlists from every server on the Apple TV
The Apple TV app SHALL list the playlists of every server in use, a section per server named when there are several, and show pinned playlists from every server in the sidebar.

#### Scenario: A playlist on a second server
- **WHEN** a person signed in to two servers opens Playlists
- **THEN** the second server's playlists show under its name, and opening one shows it from that server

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

### Requirement: Apple TV settings reach the web's TV mode
The Apple TV app's personal settings SHALL offer every setting the web's TV mode offers, with its labels, in its order, except server administration. Agents & API SHALL be offered (Your tokens with Revoke; New token with what it's for, its level and when it stops; the new token shown once with a QR code). With several servers in use, the per-server pages (Account, Languages, Notifications, Devices, Music apps, Agents & API) SHALL show "Settings for" and a pill per server, and read and save that server's settings; an account card's scope SHALL read "Your account · <server>". The section pills SHALL open their page so that Back returns to the previous one. Notifications SHALL list the person's channels with their status, switch, Test, overrides, New titles and Remove, and add channels of the web's kinds (not "This device"). Playback SHALL save Crossfade between songs, the Equalizer (on or off, preset, Flat) and what the TV remembers (the play queue, where the song was), and the TV SHALL honour Remember. Devices SHALL have Agents, and the TV SHALL refuse agents' commands while it is off. Servers SHALL offer Link a device. Settings this TV keeps (ratings, crossfade, Home's rows) SHALL be the person's, kept on each of their servers through `/me/sync`, and shown as "You, on every device".

#### Scenario: Settings of another server
- **WHEN** the TV uses two servers and the person selects the second one's pill on Languages
- **THEN** the page shows and saves the person's languages on that server

#### Scenario: Back within Settings
- **WHEN** the person opens Settings, selects Playback, then presses Menu
- **THEN** Account shows again

#### Scenario: A new token
- **WHEN** the person makes a token in Agents & API
- **THEN** its secret shows once, with a QR code, and it is listed under Your tokens

#### Scenario: Agents turned off
- **WHEN** Agents is off in Devices and an agent sends this TV a command
- **THEN** the TV doesn't run it and answers that agents may not control it

#### Scenario: Ratings on every device
- **WHEN** the person turns Rating icons off on the TV
- **THEN** the choice is stamped and given to their servers, and their other devices follow it
