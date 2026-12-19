# quality-profiles Specification

## Purpose
TBD - created by archiving change add-quality-profiles. Update Purpose after archive.

## Requirements

### Requirement: Quality ladder
Every parsed release SHALL map to one quality on an ordered ladder. The ladder goes from CAM to 2160p Remux, with resolution first, then source (HDTV < WEBRip < WEB-DL < Blu-ray < Remux).

#### Scenario: Ordering
- **WHEN** comparing `Movie.2020.1080p.WEB-DL` with `Movie.2020.720p.BluRay`
- **THEN** the 1080p WEB-DL ranks higher

### Requirement: Quality profiles
Admins SHALL manage quality profiles. Each profile has:
- allowed qualities, and a cutoff;
- accepted languages;
- optional minimum and maximum sizes for a movie, one episode and an album;
- minimum seeders;
- a minimum confidence for automatic grabs (default 70);
- hours to wait for a better release (default 0), and an optional maximum release age in days;
- preferred words with scores, rejected words, and required words;
- preferred and blocked release groups, blocked codecs and blocked HDR formats.

The server SHALL provide default profiles. A profile used by a library SHALL NOT be deletable (`409`). Each library SHALL have a default profile. Bad values (a minimum above its maximum, a negative size, a confidence outside 0–100, an unknown codec or HDR id) SHALL be refused (`400`).

#### Scenario: Default profiles
- **WHEN** a fresh server starts
- **THEN** profiles "Any HD", "1080p" and "4K" exist, and new libraries use "Any HD"

#### Scenario: Per-hour limits converted
- **WHEN** a server with per-hour size limits is upgraded
- **THEN** each becomes a movie size (× 110 minutes) and an episode size (× 45 minutes)

### Requirement: Release decisions
Given a profile, every release SHALL be accepted or rejected with reasons, and accepted releases SHALL get a score. A release SHALL be rejected when it is:
- not an allowed quality;
- missing an accepted language;
- outside the size limits of its media type (a season pack's size shared by its episodes);
- below the minimum confidence, when judged for a wanted title;
- below the minimum seeders;
- matching a rejected word, or missing every required word;
- from a blocked release group, in a blocked codec or HDR format;
- older than the maximum age;
- with an existing file: not better than that file, or the file already meets the cutoff.

Preferred words and groups SHALL add to the score, and the indexer priority SHALL break ties. `GET /api/v1/releases/search` with `profile` SHALL include each release's decision, best accepted first.

#### Scenario: Upgrade past cutoff refused
- **WHEN** the profile's cutoff is `bluray-1080p`, and the existing file is `bluray-1080p`
- **THEN** a `remux-2160p` release is rejected with "The file already meets the profile's cutoff"

#### Scenario: A season pack judged per episode
- **WHEN** an episode may be at most 3 GB, and a 10-episode pack is 40 GB
- **THEN** it is rejected with "Too large for an episode (4 GB, at most 2.9 GB)"

### Requirement: Music qualities and profiles
The ladder SHALL include audio qualities, lowest first: MP3, AAC, MP3 V0, MP3 320, FLAC, FLAC 24-bit. A release naming an audio format and no resolution or video codec SHALL map to an audio quality.

The server SHALL provide the profiles "Music: Lossless" (FLAC, FLAC 24-bit) and "Music: Any" (every audio quality, cutoff FLAC). Music libraries without a profile SHALL use "Music: Any".

#### Scenario: Lossless only
- **WHEN** an album's profile is "Music: Lossless" and the indexers offer an MP3 320 and a FLAC release
- **THEN** only the FLAC release is accepted

### Requirement: Confidence
Each release found for a wanted title SHALL get a confidence from 0 to 100 with its reasons: title (45 exact, 40 original or alternative title, 10 close spelling), year (35; one year off 25 for movies), size against the usual size of its quality for the runtime (10), and season/episode fit (10). An exact title with the year, or one year off, SHALL reach 70.

#### Scenario: Different year
- **WHEN** "Dune" (2021) is wanted and "Dune.1984.1080p.BluRay" is found
- **THEN** its confidence is below 70 and it is not grabbed on its own
