# user-data-sync Specification

## Purpose
A person's own data — settings, watch history, Favorites and Later, and playlists — is kept on every Lithium server they are signed in to, with the newest change winning per entry, so no server is a single point of loss and a stale server catches up.

## Requirements

### Requirement: Stamped entries
A server SHALL keep each account's synced data as entries: a key, a JSON value, the time of the change in milliseconds (`changed_at`), a `deleted` mark, and a sequence number that grows with every stored change of that account. Keys SHALL be `setting:<name>`, `state:<ref>`, `favorite:<ref>`, `later:<ref>` and `playlist:<id>`, where `<ref>` names a title by provider id the way the apps do (`tmdb-603`; a season `thetvdb-81189~2`; an episode `thetvdb-81189~2e5`; a track `mb-<album>~t3`) and `<id>` is the playlist's own sync id. Titles without a provider id SHALL NOT have entries. Every change a person makes through the existing API (profile and preferences, equalizer, sidebar, notification switches, photo, progress and watched, Favorites and Later, manual playlists) SHALL stamp its entry with the server's current time, later than the entry already stored.

#### Scenario: A change is stamped
- **WHEN** a person changes their audio language with `PATCH /api/v1/me`
- **THEN** `GET /api/v1/me/sync` returns `setting:audio_language` with the new value and a new sequence number

#### Scenario: Existing data is stamped on upgrade
- **WHEN** a server with existing history, Favorites and playlists is upgraded
- **THEN** each is an entry stamped with its own last change, and settings set before the upgrade carry `changed_at` 0, older than any real change

### Requirement: Reading and merging entries
`GET /api/v1/me/sync?after=<seq>` SHALL return the caller's own entries with a sequence number above `after`, in order, at most a page at a time, with the highest sequence number returned and whether more follow. `PUT /api/v1/me/sync` with `{ entries }` SHALL keep each incoming entry only when its `changed_at` is newer than the stored one (a tie keeps the stored entry) and apply it to the account's data. Values SHALL be checked as the matching endpoint checks them; an invalid or unknown entry SHALL be skipped, and so SHALL a `changed_at` more than a day in the future. Both SHALL act only on the caller's own entries; an API token with the read scope SHALL be able to read but not write. When a `PUT` keeps at least one entry, or a change is stamped, the server SHALL send `me.synced` to that account's connected apps.

#### Scenario: Newest wins
- **WHEN** a server holds `setting:audio_language` = `fre` stamped 2000 and receives `ger` stamped 3000, then `ita` stamped 3000
- **THEN** it keeps `ger`, and the account's audio language is `ger`

#### Scenario: Only one's own data
- **WHEN** a person reads or writes entries
- **THEN** they only ever see and change their own, never another account's

#### Scenario: A read token can't write
- **WHEN** an API token with the read scope calls `PUT /api/v1/me/sync`
- **THEN** the server responds `403`

### Requirement: Entries for titles a server lacks
An entry whose title a server doesn't have (or whose playlist names titles it doesn't have) SHALL be kept and passed on like any other, and SHALL be applied once a library scan or a metadata match brings the title. A removed Favorite or Later title (a tombstone) SHALL remove it from the list on the servers that have it. A playlist entry SHALL replace the playlist's name, description and titles in order, keeping titles the server has that no provider id names.

#### Scenario: A title added later picks up its history
- **WHEN** a server receives `state:tmdb-603` before it has that movie, and a scan then adds and matches it
- **THEN** the movie shows the received position and watched state

#### Scenario: Unfavorited elsewhere
- **WHEN** a server receives a tombstone for `favorite:tmdb-603`
- **THEN** that movie leaves the person's Favorites there

### Requirement: The app keeps every server up to date
The client app SHALL, for the person signed in, read each signed-in, reachable server's changes since the last round it passed to each other server, keep the newest per key, and send each server what it hasn't been given yet; a server that was unreachable SHALL receive everything it missed when it comes back. It SHALL run at start, on signing in to a server, when a server becomes reachable again, on `me.synced`, and a few seconds after the person changes something, without polling. The Home layout, crossfade, subtitle size and rating preferences SHALL be account settings synced the same way, falling back to this device's copy while offline. Settings → Servers SHALL show for each server whether the person's data is up to date there, or when it was last copied.

#### Scenario: Two servers agree
- **WHEN** the person sets their language on server A and adds a Favorite on server B
- **THEN** after a round both servers have the language and the Favorite

#### Scenario: A server comes back after a long time
- **WHEN** server B, off for a year, holds an old language and server A a newer equalizer
- **THEN** once B is back both servers have A's newer equalizer, and anything newer on B reaches A
