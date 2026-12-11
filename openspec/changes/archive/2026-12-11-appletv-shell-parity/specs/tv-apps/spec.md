## ADDED Requirements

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
