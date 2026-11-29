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
