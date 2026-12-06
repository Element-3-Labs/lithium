## ADDED Requirements

### Requirement: Tray mini player
While the desktop app runs, it SHALL show a tray icon (the menu bar on macOS, the system tray elsewhere). Clicking the icon SHALL open a mini player next to it. The secondary menu SHALL offer "Open Lithium" and "Quit Lithium", plus "Show player" where the system doesn't pass tray clicks to apps.

The mini player SHALL show what plays in the app, with play/pause, previous, next, the timeline and the volume, or "Nothing playing". Under the player it SHALL list the songs coming after the playing one, each with its length; choosing a song SHALL play it, and dragging it (or Alt+↑/↓) SHALL move it in the queue. An "Add" button at the bottom SHALL open a search of the server's music: a song, an album or an artist found SHALL go in the queue played now, next, or at the end. A "Your other apps" button at the bottom, shown while another of the person's apps is open, SHALL open the list of those apps, each with what it plays and a play/pause button. While the device's artwork colors setting is on, it SHALL take on the playing media's artwork palette, as the app does. It SHALL hide when it loses focus or on Escape. It SHALL be usable with the keyboard alone.

The mini player SHALL open no connection to the server: the main window SHALL send it what plays and SHALL run its commands, so it never appears as one of the person's apps.

#### Scenario: Pause from the tray
- **WHEN** music plays in the app and the person clicks the tray icon, then Pause
- **THEN** the music pauses, and the mini player shows it paused

#### Scenario: Move a song in the queue
- **WHEN** the person drags the third song coming up above the first in the mini player
- **THEN** that song plays right after the current one, in the mini player and in the main window

#### Scenario: Add a song from the tray
- **WHEN** the person opens "Add", searches a song and chooses "At the end"
- **THEN** the song is added at the end of the queue and the mini player shows it under the others

#### Scenario: Play from the queue
- **WHEN** an album plays and the person chooses its fourth song in the mini player's queue
- **THEN** the fourth song plays

#### Scenario: Another app
- **WHEN** the person's TV app plays a film and they open the mini player, then "Your other apps"
- **THEN** the TV app is listed with the film, and its play/pause button pauses the TV

### Requirement: Keep running when the window closes
Closing the desktop app's window SHALL hide it, without stopping playback or the local server. The first time, the app SHALL say through a system notification that it is still running in the tray. Quitting from the tray, the app menu or the system shortcut SHALL end the app as before. On macOS, clicking the Dock icon SHALL show the window again.

#### Scenario: Close while music plays
- **WHEN** music plays and the person closes the window
- **THEN** the window goes away, the music keeps playing, and the tray icon stays

#### Scenario: Quit from the tray
- **WHEN** the person chooses "Quit Lithium" in the tray menu
- **THEN** the app ends, and the local server it started stops

### Requirement: Tray player setting
The desktop app SHALL offer a "Tray player" setting, on by default. Off, the tray icon SHALL be gone and closing the main window SHALL quit Lithium. The choice SHALL be kept by the desktop app, so the icon never shows at start when it is off.

#### Scenario: Turn the tray player off
- **WHEN** the person turns the tray player off in the settings and closes the window
- **THEN** the tray icon is gone and Lithium quits, its server stopped

#### Scenario: Off after a restart
- **WHEN** the person opens Lithium again with the tray player off
- **THEN** no tray icon appears, not even briefly
