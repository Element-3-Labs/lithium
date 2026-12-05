## ADDED Requirements

### Requirement: Every answer format a definition declares
Sites SHALL be read whether their definition declares HTML, JSON or XML answers. XML SHALL be read as written, with the definition's CSS selectors.

#### Scenario: A Torznab-style feed
- **WHEN** a site's search answers an RSS feed with CDATA titles, `<link>`, `<enclosure url>` and `torznab:attr` values
- **THEN** each item is a release with its title, details link, download link, info hash, seeders and date

### Requirement: Definitions' patterns and dates as written
Regular expressions with lookaround or backreferences SHALL run, and `dateparse` SHALL take .NET layouts as well as Go ones.

#### Scenario: A .NET date layout
- **WHEN** a field is parsed with `ddd, dd MMM yyyy HH:mm:ss zzz` from `Sun, 18 Jan 2026 04:05:41 +0000`
- **THEN** its date is 2026-01-18T04:05:41Z

### Requirement: Definitions judged again with a newer engine
On start, the server SHALL judge the stored definitions again, so whether each can be added follows the running engine.

#### Scenario: A definition that couldn't run, now can
- **WHEN** a stored definition was marked "xml responses" and the engine now reads XML
- **THEN** after a restart it can be added, without waiting for its file to change
