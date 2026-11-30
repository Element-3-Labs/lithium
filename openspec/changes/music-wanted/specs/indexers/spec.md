## ADDED Requirements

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
