# search-filters Specification

## Purpose
TBD - created by archiving change search-filters. Update Purpose after archive.

## Requirements

### Requirement: Search filters
The Search page (web and Apple TV) SHALL offer filters under the search box: a kind (All, Movies, TV Shows, Music, Videos, Radio; only the kinds the person's libraries have), a year (any, or a decade), and, when TMDB is available, a platform (any, or one of the region's main streaming services from TMDB's watch providers). One kind is chosen at a time. The filters SHALL narrow both the person's own results and the titles from the providers. The filters SHALL be kept in the page's address. They SHALL work with a keyboard or a remote alone.

#### Scenario: Movies only
- **WHEN** a person searches "heat" and chooses Movies
- **THEN** only movies are shown, from their libraries and from the providers

#### Scenario: A decade
- **WHEN** a person chooses the 1990s
- **THEN** only titles from 1990 to 1999 are shown

#### Scenario: A streaming service
- **WHEN** a person chooses Netflix
- **THEN** only titles that stream on Netflix in their region are shown, with a credit to JustWatch for the data

#### Scenario: Back keeps the filters
- **WHEN** a person opens a result, then goes back
- **THEN** the search and its filters are as they were

### Requirement: Albums and songs in search
Search SHALL find albums and songs by their own titles. Under All, they SHALL show in their own rows (Albums, Songs) after the titles. Under Music, artists, albums and songs SHALL each have a section with its own "Load more". A song's row SHALL name and link its artist and album, and play the song when activated.

#### Scenario: A song
- **WHEN** a person searches "digital love"
- **THEN** the song shows under Songs, naming its album and artist, and activating it plays it
