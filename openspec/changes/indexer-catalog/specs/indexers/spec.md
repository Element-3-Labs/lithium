## MODIFIED Requirements

### Requirement: Indexer configuration
Admins SHALL add, list, update and remove indexers of three kinds:
- **Torznab and Newznab feeds**, each with a name, a URL and an API key;
- **sites (`cardigann`)**, each with a name, the id of the site definition it was added from, and the values of that definition's settings (see `indexer-catalog`).

Every indexer SHALL have:
- optional categories;
- an enabled flag and a priority.

The API key and secret site settings SHALL never be returned. `POST /api/v1/indexers/{id}/test` SHALL check the indexer and report success or the error. For a feed, it checks the feed's capabilities. For a site, it signs in when the definition requires it, then runs a search with no keywords, and the result must parse.

The core SHALL ship no indexer definitions and no definitions source.

#### Scenario: Add and test
- **WHEN** an admin adds a Torznab URL with a valid key and tests it
- **THEN** the test succeeds, and the indexer lists the search types it supports

#### Scenario: Add and test a site
- **WHEN** an admin adds a public site from the catalog and tests it
- **THEN** the test succeeds, and the indexer lists the search types its definition supports

### Requirement: Release search
`GET /api/v1/releases/search` SHALL query every enabled indexer in parallel, feeds and sites alike, and return merged results, de-duplicated by info hash or guid. It takes a text query, or a movie (IMDb or TMDB id) or episode (TVDB id, season, episode). A site without id search SHALL be searched by the title's name (with the season and episode for an episode), as a feed without id search is.

An indexer that fails or times out SHALL be recorded as failing without failing the search. Each result SHALL include the parsed release information.

#### Scenario: One indexer down
- **WHEN** one of two indexers times out
- **THEN** the search returns the other indexer's results, and the failing indexer shows its error

#### Scenario: A feed and a site together
- **WHEN** a Torznab feed and a site both list the release with the same info hash
- **THEN** the search returns it once, from the indexer with the higher priority

### Requirement: Indexer credentials
An indexer MAY have, besides its API key:
- a username and password, sent as HTTP Basic auth (feeds), or used in the site's sign-in form (sites);
- a cookie header.

They SHALL be write-only: responses report only whether each is set. For a feed, they SHALL be sent with every request to the indexer. For a site, the sign-in's session cookies SHALL be sent with every request to the site's hosts. When a `.torrent` link from that indexer is fetched, they SHALL be sent only if the link is on the indexer's host.

#### Scenario: Basic auth
- **WHEN** an indexer behind Basic auth is saved with its username and password, then tested
- **THEN** the test succeeds, and the response holds `password_set: true` but not the password

#### Scenario: Cookie stays on its host
- **WHEN** a grabbed release links to a `.torrent` on another host
- **THEN** the request carries neither the indexer's cookie nor its Basic auth
