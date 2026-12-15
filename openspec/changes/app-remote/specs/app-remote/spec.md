## Purpose

Lets a person see what their other open Lithium apps play and control them from the app in their hand: pause the music on the other computer, move a queue to the TV, pull what the desktop plays to the laptop.

## ADDED Requirements

### Requirement: What an app plays
Every signed-in app of a local account SHALL report what it shows on its event connection, whatever "Let agents control this app" says. The report keeps its current fields (page, what's open, the text `now_playing`, `paused`, the actions, the platform).

It SHALL add `playing` while something plays, and `null` otherwise. `playing` holds:
- the item's reference;
- title, subtitle and poster;
- kind (`video` or `music`);
- position in seconds, and the time that position was read;
- duration;
- paused;
- volume (0 to 1);
- whether next, previous and seek are possible.

It SHALL also say whether agents may command the app (`agents`).

The app SHALL send a report when what plays changes, when it pauses or resumes, when it seeks, and when the volume changes. It need not send one for the position moving on its own: the reader works that out from the read time.

#### Scenario: Music on the desktop
- **WHEN** the desktop app plays "Out of It" by Brad Sucks, at 1:12
- **THEN** its report's `playing` has the title, the artist as subtitle, kind `music`, position 72, `paused` false, and `next` true when the queue has a following track

#### Scenario: Nothing plays
- **WHEN** the player closes
- **THEN** the next report's `playing` is `null`

### Requirement: Your other apps, live
`GET /api/v1/apps` SHALL keep listing the apps a request may command. When an app sends a report, the server SHALL send a targeted `app.report` event, with that app's id and report, to the other device sessions of the same person. When an app goes away, it SHALL send `app.report` with a `null` report. Nobody else SHALL receive these events.

#### Scenario: The other computer pauses
- **WHEN** Alex has the desktop app and a browser tab open, and pauses the music on the desktop
- **THEN** the browser tab receives `app.report` for the desktop app, with `paused` true, within 2 seconds

#### Scenario: Another person
- **WHEN** Sam's app reports
- **THEN** Alex's apps receive no event for it

### Requirement: Controlling an app's playback
`POST /api/v1/apps/{id}/command` SHALL accept, besides its current commands:
- the player controls `toggle`, `seek` (with a position in seconds, from 0), `volume` (with a level from 0 to 1) and `jump` (with an index into the queue, from 0);
- `play`, with up to 500 items (references), the index to start at, and an optional position.

The server SHALL answer `400` for a missing or out-of-range value.

The app SHALL apply player controls to whatever plays: the music queue or a video. It SHALL answer `ok: false` with a reason when nothing plays, or when the control doesn't apply (`jump` or `next` on a video with nothing after it). `play` SHALL start the items as a queue on that app, through the same checks as playing them there by hand (library access, age limit).

#### Scenario: Seeking a video on another app
- **WHEN** Alex's laptop sends `seek` with position 600 to Alex's desktop app, which plays a movie
- **THEN** the movie jumps to 10:00, the answer is ok, and the next report shows position 600

#### Scenario: A bad volume
- **WHEN** a command `volume` with level 3 is sent
- **THEN** the server answers `400` and the app receives nothing

#### Scenario: Nothing to control
- **WHEN** `toggle` is sent to an app that plays nothing
- **THEN** the answer is `ok: false`, saying nothing plays

### Requirement: Whose apps a person controls
Commands sent by a person from one of their apps (a device session) SHALL reach only that person's own apps. A person's command to another person's app SHALL get `404`, including from an admin. Agents (API tokens) SHALL keep their rule: their person's apps, and every local account's apps for the owner and admins with a `full` token.

An app with "Let agents control this app" off SHALL refuse commands from agents. It SHALL still obey its person's other apps. Agent commands SHALL keep showing that an agent is using the app. A command from another app SHALL show a brief notice naming that app instead.

#### Scenario: An admin's laptop
- **WHEN** an admin's app sends `pause` to Sam's TV app
- **THEN** the server answers `404`

#### Scenario: Agents off
- **WHEN** Alex turned off "Let agents control this app" on the TV, and an agent with Alex's token sends `pause` to it
- **THEN** the TV refuses it; when Alex's laptop sends `pause`, the TV pauses

### Requirement: The Remote panel
The web UI SHALL have a Remote panel on every platform. It SHALL list the person's other open apps with:
- the device name and kind;
- what each one plays (poster, title, subtitle, a moving position, paused or playing);
- "Nothing playing" when nothing does.

The list SHALL update live.

Choosing an app SHALL put this app in control of it (see "Controlling an app from this app's player").

The panel SHALL be reachable:
- from "Your other apps" in the profile menu, shown only while the person has another app open that can be controlled;
- from the command palette ("Control another app");
- from the "Your other apps" button of every player.

Every control SHALL work with a D-pad and a keyboard, with visible focus. The panel SHALL focus the first app when it opens.

#### Scenario: Pausing the other computer
- **WHEN** Alex opens the Remote panel in a browser, chooses "Office Mac", and presses pause in the player bar
- **THEN** the music on the desktop app pauses, and the bar shows it paused

#### Scenario: No other app
- **WHEN** Alex has only one app open
- **THEN** the profile menu shows no "Your other apps", and the panel (from the palette) says no other app is open

### Requirement: Controlling an app from this app's player
While this app controls another app, its player bar and queue SHALL be that app's:
- the player SHALL be the same as when it plays here: the full music bar for music (artist and album links, shuffle, repeat, queue, mute, volume) and its full-screen player (opened from the bar or with N: the cover, the timeline, every control, lyrics, the queue's covers either side), the full-screen video controls for a video. A line in the accent colour along the top of the bar and of the full-screen player SHALL mark them as another app's; the sleep timer, which acts on this app, SHALL not show there;
- the player's "Your other apps" button SHALL name the controlled app and be marked apart; the profile menu SHALL say so too;
- the queue SHALL list that app's queue, and playing a song from it, moving, removing, clearing what comes next, shuffle and repeat SHALL edit that app's queue (`queue` command, counted in the report's queue, refused when the queue changed meanwhile);
- Play, Play next and Add to queue elsewhere in this app SHALL keep acting on this app's own queue.

Every player (music and video) SHALL have a "Your other apps" button, shown while there is another app to control, opening a menu: "This app" and each other app with what it plays. Choosing an app takes control of it; a video playing here closes first.

Each device SHALL have a name, set in Settings → Devices, that the person's other apps show.

Taking control SHALL pause what plays here; this app's own bar SHALL come back, paused, when control stops. Control SHALL stop when the person stops it, chooses "This app", or the controlled app closes (said in a notice).

#### Scenario: Next from the laptop
- **WHEN** Alex controls "Office Mac" from the laptop and presses Next in the laptop's bar
- **THEN** the desktop app plays its next track, and the laptop's bar shows it

#### Scenario: The full-screen player of the other app
- **WHEN** Alex controls the living-room Apple TV from the iPhone while it plays a song, and taps the song in the bar
- **THEN** the full-screen player opens with that song, marked by the line along its top, and Play, Pause, Next and seeking there drive the Apple TV

#### Scenario: Removing a song of the other queue
- **WHEN** Alex opens the queue while controlling "Office Mac" and removes track 5
- **THEN** track 5 leaves the desktop app's queue, and the list shows it gone
