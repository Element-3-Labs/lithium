## ADDED Requirements

### Requirement: Linking Trakt and Simkl
A signed-in person SHALL be able to link Trakt or Simkl to their account on a server with a device code: `POST /api/v1/me/tracking/{kind}/device` SHALL return a user code and an address, and `PUT /api/v1/me/tracking/{kind}` with the device code SHALL respond `409` while the code isn't approved, and link the account once it is. `GET /api/v1/me/tracking` SHALL list the links with their name, last sync and last error, and whether each service has app keys on the server. A link SHALL be turned off with `PATCH` and removed with `DELETE`. The service's tokens SHALL be stored sealed and never returned.

#### Scenario: Link Trakt with a code
- **WHEN** a person asks for a Trakt code, approves it on Trakt, and the app sends the device code
- **THEN** the link shows their Trakt name, and a first sync starts

#### Scenario: No app key
- **WHEN** the server has no Trakt key
- **THEN** asking for a code responds `409`, and the app says an admin must add one

### Requirement: Two-way sync
For each enabled Trakt or Simkl link, the server SHALL, every 15 minutes and about 20 seconds after the person finishes a title, bring in watched movies and episodes, ratings newer than its own, and new watchlist entries (to Later) for titles in the person's libraries matched by TMDB, IMDb or TheTVDB id, and send what the person finished, rated or added to Later since the last sync. `POST /api/v1/me/tracking/{kind}/sync` SHALL sync at once and return how many titles came in and went out.

#### Scenario: Watched on Trakt
- **WHEN** Trakt lists a film as watched and the film is in the person's library
- **THEN** after the sync the film is marked watched in Lithium

#### Scenario: Finished in Lithium
- **WHEN** the person plays a film to the end
- **THEN** the next sync sends it to Trakt's history

### Requirement: Letterboxd
A person SHALL be able to link a Letterboxd username (checked against letterboxd.com); its diary RSS SHALL be read at each sync and new entries marked watched with their rating. `POST /api/v1/me/tracking/letterboxd/import` SHALL take a Letterboxd export (zip or CSV, at most 50 MB), mark its films watched with their ratings, add its watchlist to Later when asked, and return the rows read, added and not found. `GET /api/v1/me/tracking/letterboxd/export` SHALL return the person's watched films as a CSV in Letterboxd's import format.

#### Scenario: Import an export
- **WHEN** a person imports a Letterboxd zip with two watched films, one in their library
- **THEN** the response reports 2 rows, 1 added, 1 not found, and the film is watched

### Requirement: Watch history settings
The web app and the Apple TV app SHALL offer Settings → Watch history, usable with a keyboard or a remote alone, to link, turn off, sync and unlink each service; the web app SHALL also import and export Letterboxd files. The web server settings SHALL take the Trakt and Simkl app keys.

#### Scenario: Link from the TV
- **WHEN** a person opens Watch history on the Apple TV and picks Connect Trakt
- **THEN** a code and a QR show, and the link appears once they approve it on their phone
