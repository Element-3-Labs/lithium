# indexers Specification

## Purpose
TBD - created by archiving change add-indexers. Update Purpose after archive.

## Requirements

### Requirement: Indexer configuration
Admins SHALL add, list, update and remove Torznab and Newznab indexers, each with:
- a name, a URL and an API key;
- optional categories;
- an enabled flag and a priority.

The API key SHALL never be returned. `POST /api/v1/indexers/{id}/test` SHALL check the indexer's capabilities and report success or the error. The core SHALL ship no indexer definitions.

#### Scenario: Add and test
- **WHEN** an admin adds a Torznab URL with a valid key and tests it
- **THEN** the test succeeds, and the indexer lists the search types it supports

### Requirement: Release search
`GET /api/v1/releases/search` SHALL query every enabled indexer in parallel and return merged results, de-duplicated by info hash or guid. It takes a text query, or a movie (IMDb or TMDB id) or episode (TVDB id, season, episode).

An indexer that fails or times out SHALL be recorded as failing without failing the search. Each result SHALL include the parsed release information.

#### Scenario: One indexer down
- **WHEN** one of two indexers times out
- **THEN** the search returns the other indexer's results, and the failing indexer shows its error

### Requirement: Release name parsing
Release titles SHALL be parsed into:
- title, year, season and episodes;
- resolution, source, video codec, HDR format, audio;
- languages, release group, and proper or repack.

#### Scenario: Movie release
- **WHEN** the title is `The.Matrix.1999.2160p.UHD.BluRay.REMUX.HDR.DV.HEVC.TrueHD.7.1.Atmos-GROUP`
- **THEN** it parses as The Matrix (1999), 2160p, Remux, HEVC, Dolby Vision + HDR10, TrueHD Atmos, group GROUP

### Requirement: Indexer credentials
An indexer MAY have, besides its API key:
- a username and password, sent as HTTP Basic auth;
- a cookie header.

They SHALL be write-only: responses report only whether each is set. They SHALL be sent with every request to the indexer. When a `.torrent` link from that indexer is fetched, they SHALL be sent only if the link is on the indexer's host.

#### Scenario: Basic auth
- **WHEN** an indexer behind Basic auth is saved with its username and password, then tested
- **THEN** the test succeeds, and the response holds `password_set: true` but not the password

#### Scenario: Cookie stays on its host
- **WHEN** a grabbed release links to a `.torrent` on another host
- **THEN** the request carries neither the indexer's cookie nor its Basic auth

### Requirement: Challenge solver
Admins MAY set a challenge-solver URL (FlareSolverr-compatible). When an indexer answers with an anti-bot challenge:
- Lithium SHALL ask the solver;
- it SHALL reuse the resulting cookies and user agent for that host for 30 minutes;
- it SHALL retry the request once.

Without a solver, the error SHALL say the site needs one.

#### Scenario: Challenge passed
- **WHEN** an indexer answers a search with a challenge and a solver is set
- **THEN** the solver is called once, the retried search succeeds, and the next search goes straight through with the cached clearance

#### Scenario: No solver
- **WHEN** an indexer answers with a challenge and no solver is set
- **THEN** the indexer's error says it needs a challenge solver

### Requirement: Indexer seeding rules
An indexer MAY set its own sharing rules for the downloads grabbed from it; without them those downloads follow the Downloads settings. Its rules SHALL be a share ratio and a seeding time, where 0 means no limit, and whether both are needed or either is enough. An empty ratio or time uses the global setting. With both needed, a download SHALL keep seeding until every non-zero limit is met; with either, until one is. With no limit at all, it seeds on.

An indexer MAY say whether its finished downloads leave the list once imported and done sharing; empty uses the Downloads settings.

An indexer MAY cap the upload speed of its downloads in KB/s, on top of the global limits; empty or 0 is no cap. The cap SHALL hold after a server restart and SHALL apply to its running downloads when it changes.

The indexer dialog SHALL offer the Downloads settings' sharing choices (Until shared once, For a day, Always, Custom) and "Same as Downloads settings".

#### Scenario: Ratio met, time not
- **WHEN** a download from an indexer requiring ratio 1.0 and 72 hours, both needed, has reached ratio 2.0 after 1 hour
- **THEN** it keeps seeding

#### Scenario: Either is enough
- **WHEN** a download from an indexer set to ratio 1.0 or 24 hours, either enough, has reached ratio 1.0 after 1 hour
- **THEN** it stops seeding

#### Scenario: Leaves the list for one tracker only
- **WHEN** the Downloads settings keep finished downloads, an indexer says they leave the list, and a download from it is imported and done sharing
- **THEN** it leaves the list, its files stay, and a finished download added by hand stays listed

#### Scenario: Upload cap across a restart
- **WHEN** an indexer caps uploads at 100 KB/s and the server restarts while one of its downloads seeds
- **THEN** that download is added again with the 100 KB/s cap

### Requirement: Audio search
Album searches SHALL default to the audio category 3000. They SHALL use `t=music` with `artist` and `album` when the indexer's capabilities list audio search, and a text search "Artist Album" otherwise. An indexer's own categories SHALL replace the default, as for other searches.

#### Scenario: Indexer without audio search
- **WHEN** an indexer's capabilities don't list audio search
- **THEN** the album is searched with `t=search&q=Artist Album&cat=3000`

### Requirement: Audio release parsing
Release titles SHALL also be parsed for audio quality: FLAC with 24-bit, FLAC, MP3 at 320 or V0, MP3, AAC.

#### Scenario: Hi-res release
- **WHEN** the title is `Sia - 1000 Forms of Fear (2014) [FLAC 24bit]`
- **THEN** it parses as title "Sia - 1000 Forms of Fear", year 2014, quality FLAC 24-bit

### Requirement: Indexer media types
An indexer MAY be limited to media types: any of `movie`, `show`, `album`, given as `media` on create and update and returned on list. An empty list (the default) means every type. Any other value SHALL be rejected with 400.

A release search for a movie, a show or an album SHALL skip the indexers whose media types leave that type out, before any of their search budget is spent. A free-text search with no type SHALL search every enabled indexer.

#### Scenario: Music only
- **WHEN** indexer A is used for `album` only and indexer B for every type, and a movie is searched
- **THEN** only B is queried

#### Scenario: Default
- **WHEN** an indexer has no media types set
- **THEN** it is searched for movies, shows and albums

#### Scenario: Unknown type
- **WHEN** an admin sets `media: ["books"]`
- **THEN** the request fails with 400 and nothing changes

#### Scenario: Free text
- **WHEN** an admin searches releases by text with no type
- **THEN** every enabled indexer is queried, whatever its media types
