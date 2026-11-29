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
- size limits per hour of runtime;
- minimum seeders;
- preferred words with scores, and rejected words.

The server SHALL provide default profiles. A profile used by a library SHALL NOT be deletable (`409`). Each library SHALL have a default profile.

#### Scenario: Default profiles
- **WHEN** a fresh server starts
- **THEN** profiles "Any HD", "1080p" and "4K" exist, and new libraries use "Any HD"

### Requirement: Release decisions
Given a profile, every release SHALL be accepted or rejected with reasons, and accepted releases SHALL get a score. A release SHALL be rejected when it is:
- not an allowed quality;
- missing an accepted language;
- outside the size limits;
- below the minimum seeders;
- matching a rejected word;
- with an existing file: not better than that file, or the file already meets the cutoff.

`GET /api/v1/releases/search` with `profile` SHALL include each release's decision, best accepted first.

#### Scenario: Upgrade past cutoff refused
- **WHEN** the profile's cutoff is `bluray-1080p`, and the existing file is `bluray-1080p`
- **THEN** a `remux-2160p` release is rejected with "The file already meets the profile's cutoff"
