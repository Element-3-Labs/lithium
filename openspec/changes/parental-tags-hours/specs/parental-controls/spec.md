## ADDED Requirements

### Requirement: Tag limits
Admins SHALL be able to give a `user` account blocked tags and allowed tags through `PATCH /api/v1/users/{id}` (`blocked_tags`, a list; `allowed_tags`, a list or null), and an account holder SHALL be able to give them to a profile through `PUT /api/v1/me/profiles/{uid}`. Tags SHALL be trimmed, kept once regardless of letter case, at most 50, each at most 100 characters. Giving them to an owner or admin SHALL respond `400`; becoming an admin SHALL clear them.

An item SHALL be hidden from the account, wherever an age limit hides items, when it, its parent or its grandparent has a blocked tag (letter case ignored). When allowed tags are set, an item in a movies or shows library SHALL be hidden unless it, its parent or its grandparent has one of them; music and other libraries SHALL be left alone.

#### Scenario: A blocked tag hides a film and a show's episodes
- **WHEN** a person's blocked tags are `horror`, a film is tagged `Horror` and a show is tagged `horror`
- **THEN** the film is not listed and responds `404`, and the show's episodes respond `404`

#### Scenario: Only tagged titles
- **WHEN** a person's allowed tags are `family` and one film of three is tagged `Family`
- **THEN** their movies library lists only that film, and their music library is unchanged

### Requirement: Viewing hours
Admins SHALL be able to give a `user` account viewing hours through `PATCH /api/v1/users/{id}` (`schedule`: a list of periods `{days, from, to}`, days 1 for Monday to 7 for Sunday, times `HH:MM` up to `24:00`; null for any time), and an account holder SHALL be able to give them to a profile. An end before the start SHALL run past midnight. Invalid periods SHALL respond `400`.

Outside the hours, in the server's local time, starting playback, streaming a file, saving an offline copy and streaming through the Jellyfin and Subsonic music APIs SHALL be refused with `403` and a message naming the allowed hours. An empty list SHALL allow no time at all.

#### Scenario: Outside the hours
- **WHEN** a person's hours cover every day but today and they start playing a film
- **THEN** the server responds `403` with "Watching isn’t allowed right now. Allowed: …", and the app shows it

#### Scenario: Within the hours
- **WHEN** their hours are every day from 00:00 to 24:00
- **THEN** the file streams

### Requirement: Editing tags and hours in the apps
The web user dialog and the profile editors (web and Apple TV) SHALL offer "Hide titles tagged" and "Only show titles tagged" as comma-separated lists, and "Only at set hours" with periods of day toggles and from/to times, each usable with a keyboard or a remote alone. Profiles listed in Settings SHALL mention tag limits and their hours.

#### Scenario: Setting hours from the keyboard
- **WHEN** an admin turns on "Only at set hours" for Sam, toggles today off with Space and saves
- **THEN** Sam's hours are every other day from 16:00 to 20:00
