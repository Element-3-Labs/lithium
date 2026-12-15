## ADDED Requirements

### Requirement: Metadata edited by hand
Admins SHALL be able to set a title's title, sort title, year, release date, tagline, summary, genres, studios and tags. Each of these fields set by hand, tags excepted, SHALL be locked: no refresh (a provider match, an NFO file, details or music genres) SHALL change it, and a locked title, summary or tagline SHALL be shown as is whatever the reader's description language. An admin SHALL be able to unlock a field, which refreshes the title so the providers fill it again. Items SHALL list their locked fields and their tags. The web UI SHALL offer "Edit info…" on a title's page with every field, and an unlock beside each locked one.

#### Scenario: An edit survives a full refresh
- **WHEN** an admin sets a film's title and summary, then replaces all its info
- **THEN** the film keeps the title and summary set by hand, and both are listed as locked

#### Scenario: Unlocking gives a field back
- **WHEN** an admin unlocks a film's summary
- **THEN** the summary is no longer locked, and the provider's summary replaces it after the refresh

#### Scenario: Readers of another language
- **WHEN** a person reading French opens a film whose title an admin set by hand
- **THEN** they see the title as set, not the French translation

#### Scenario: Invalid edits
- **WHEN** an admin sends a year outside 1800 to 2200, a date that isn't one, an empty title, or an unknown field to unlock
- **THEN** the server answers 400 and changes nothing

#### Scenario: Only admins edit
- **WHEN** a user who isn't an admin edits a title
- **THEN** the server answers 403
