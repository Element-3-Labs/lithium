## ADDED Requirements

### Requirement: One command catalog for the palette and Raycast
The palette and the Raycast extension SHALL offer the same commands, with the same labels and groups, from one shared catalog.

A command SHALL either run (and answer with a message) or open a list of commands. It MAY:
- ask a question first (a reason);
- ask for confirmation (removing files, replacing info);
- refresh while shown (downloads, jobs, stats).

#### Scenario: The same downloads in both
- **WHEN** an admin opens the downloads of a server, in the palette or in Raycast
- **THEN** both list the same downloads, with progress, speed and time left
- **AND** both offer Pause or Resume, Move to top, Remove, and Remove with files

#### Scenario: Refusing with a reason
- **WHEN** an admin chooses "Refuse with a reason…" on a pending request and types a reason
- **THEN** the request is refused with that reason

#### Scenario: Removing files asks first
- **WHEN** an admin chooses "Remove with files" on a download
- **THEN** nothing is removed until they confirm

### Requirement: Playback and the queue from the catalog
The catalog SHALL control the app it targets:
- play/pause, next, previous, shuffle, repeat and volume;
- the queue: list it, play an entry, remove one, play one next;
- titles: play, play next and add to queue, without replacing the queue.

"Move playback" SHALL:
- play the same queue, from the same place, in another open app of the person;
- then stop it in the first one.

#### Scenario: Adding to the queue
- **WHEN** music plays and the person chooses "Add to queue" on an album
- **THEN** its songs join the end of the queue
- **AND** what plays doesn't change

#### Scenario: Moving playback
- **WHEN** a song plays in the desktop app and the person moves playback to a browser tab
- **THEN** the tab plays the same queue from the same song and second
- **AND** the desktop app stops

### Requirement: Server jobs from the catalog
For each server where the person is an admin, the catalog SHALL offer:
- **Downloads:** pause, resume, move to top, remove (with or without files), pause all, resume all, remove finished.
- **Requests:** accept, refuse, refuse with a reason.
- **Jobs:** each job's state, what is left, the time left and what it waits behind; cancel, pause or resume, as the job allows.
- **Stats:** CPU, memory, network, downloads, streams and transcodes, free disk and counts, refreshed while shown.
- **Libraries:** scan, fill in missing info, or replace all info, for each library or all of them.
- **Wanted:** the list, and adding a found title.

People who aren't admins SHALL see none of these.

The catalog SHALL also offer:
- **Continue watching** and **Recently added**, as titles;
- **Request** for titles not in any library.

#### Scenario: Not an admin
- **WHEN** a person who isn't an admin of a server opens the palette
- **THEN** no downloads, requests to decide, jobs or stats of that server are offered

### Requirement: The Manage token level
An API token MAY have the level `manage`, between `control` and `full`. Beyond what `control` allows, it SHALL allow:
- the downloads;
- accepting and refusing requests;
- cancelling, pausing and resuming jobs;
- scanning libraries and refreshing their info;
- the wanted list.

It SHALL NOT allow any other write, such as settings, users, libraries or tokens. Like every level, it SHALL add nothing to the person's own rights.

#### Scenario: Pausing a download with a Manage token
- **WHEN** an admin's `manage` token pauses a download
- **THEN** the download pauses

#### Scenario: Settings stay out of reach
- **WHEN** a `manage` token changes a server setting
- **THEN** the server answers 403

### Requirement: Apps offer the palette's fixed rows as actions
An open app SHALL report the command palette's fixed rows among its actions, each with a stable id:

| Rows | Id |
|---|---|
| Go to pages | `go:<path>` |
| Library views | `view:…` |
| Actions | `do:<action>` |
| Server switches | `switch:<server>` |

Running a row SHALL behave like the palette:
- a `go:` or `view:` action opens its page;
- a `do:` action does what the palette does.

Sign out, feedback and "Control another app" SHALL NOT be reported.

#### Scenario: Opening Settings from outside
- **WHEN** a client with a `control` token sends `{type: "action", id: "go:/settings"}` to an app
- **THEN** the app opens Settings and answers ok

#### Scenario: Sign out isn't offered
- **WHEN** a client lists an app's actions
- **THEN** no action signs out

### Requirement: Raycast controls Lithium
The Raycast extension SHALL:
- keep several servers, each with its own token;
- offer the catalog;
- offer hotkey commands without a window: play/pause, next and previous;
- pass words as a voice command;
- show two menu bars:
  - **Now Playing:** what plays, with the player's controls;
  - **Activity:** download speed, pending requests and running jobs.

It SHALL control an app picked in this order, unless the person chose one:
1. the app that's playing;
2. else a desktop app named like this Mac;
3. else the first one listed.

When nothing happens, it SHALL say why:
- no app is open;
- agents are turned off on that app;
- the token's level is too low;
- the app didn't answer.

#### Scenario: Play/Pause from a hotkey
- **WHEN** music plays in the desktop app and the person presses their Play/Pause hotkey in Raycast
- **THEN** the music pauses and Raycast shows "Paused"

#### Scenario: Agents turned off
- **WHEN** the chosen app has "Let agents control this app" off
- **THEN** Raycast shows that the app refused, with its message
