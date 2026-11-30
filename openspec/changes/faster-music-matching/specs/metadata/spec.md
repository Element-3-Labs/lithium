## MODIFIED Requirements

### Requirement: Automatic matching
After every scan, and on server start, the server SHALL process items whose metadata is `pending`, and items `failed` more than one hour ago, in the background. Movies SHALL be matched by title and year, shows by title, artists by name, albums by title and artist. An album whose artist is matched SHALL be matched against that artist's albums and EPs, fetched at most once per artist in a run; when none of them has a fitting title, the album SHALL be matched by title and artist search. The provider's candidates SHALL be scored rather than taken in order:
- **title:** case, punctuation, accents and articles ignored; the original title counts too;
- **year:** exact best, ±1 close; any other year counts against a candidate without ruling it out;
- **popularity;**
- **runtime:** for movies, the file's real duration against the candidate's runtime.

The best candidate SHALL win. The item SHALL keep a match confidence (0–100) and the reasons that count against it. A match with confidence under 60, or with a close runner-up, is *doubtful*. A match SHALL set the canonical title, overview, year or air date, genres, external ids, poster and backdrop when the provider has them, and status `matched`. No result SHALL set `unmatched`; a provider or network error SHALL set `failed`. The title parsed from the file SHALL keep identifying the item in later scans. Downloading one item's artwork SHALL NOT hold back the provider requests of the next items.

#### Scenario: Movie match
- **WHEN** "The Matrix" (1999) is pending and a TMDB key is set
- **THEN** it becomes `matched` with TMDB's overview, poster and its TMDB and IMDb ids

#### Scenario: A remaster's year
- **WHEN** `SEVEN (2020)/SEVEN (2020).mkv` runs 127 minutes and TMDB has *Se7en* (1995, 127 min, very popular) and *Seven* (2020, 92 min)
- **THEN** it matches *Se7en* (1995) and is doubtful because the year differs from the file's

#### Scenario: Provider down
- **WHEN** a provider request fails
- **THEN** the item is `failed`, and is retried after at least one hour

#### Scenario: Albums of one artist
- **WHEN** a music library has `Daft Punk/Discovery` and `Daft Punk/Homework`, and Daft Punk is matched
- **THEN** both albums are matched from one MusicBrainz request for Daft Punk's albums, with no album search

#### Scenario: Album outside the artist's albums
- **WHEN** an album's title fits none of its matched artist's albums and EPs (a single or a compilation)
- **THEN** it is matched by a title and artist search, as before

### Requirement: Rate limits and privacy
Requests to MusicBrainz SHALL be at most one per second; requests to TVmaze at most two per second. Retries after a busy answer SHALL count toward these limits. Every provider request SHALL carry a User-Agent naming Lithium and its version, and SHALL NOT contain any user's personal data (names, email addresses, usernames).

#### Scenario: Large music library
- **WHEN** 100 albums are pending
- **THEN** MusicBrainz receives at most one request per second

#### Scenario: Busy MusicBrainz
- **WHEN** MusicBrainz answers 503 while several items are being matched
- **THEN** the retries and the other items' requests together stay at one request per second or fewer
