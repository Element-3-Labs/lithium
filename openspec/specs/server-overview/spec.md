# server-overview Specification

## Purpose
TBD - created by archiving change server-overview. Update Purpose after archive.

## Requirements

### Requirement: Collection statistics
`GET /api/v1/stats` SHALL return, for administrators only:
- counts by item kind;
- per-library items, files, size and duration;
- the total duration;
- free and total space for each disk the libraries use;
- the 12 most recently added titles;
- breakdowns by resolution, video codec, HDR kind, audio format (Atmos separately), channel layout and container, with average and maximum bitrate;
- how many files have been analysed;
- the top genres, titles per decade, and top actors and directors;
- counts and examples of items that need attention.

A title's duration SHALL be its longest analysed file, or else its runtime from metadata.

#### Scenario: An administrator opens the overview
- **WHEN** an administrator requests the statistics
- **THEN** the totals match the libraries, and the breakdowns count only analysed files, with the analysed count alongside

#### Scenario: Someone else asks
- **WHEN** a user who is not an administrator requests the statistics
- **THEN** the server answers 403

### Requirement: Every file gets analysed
The background worker SHALL read the media info of every file that has none, pausing while something plays. It SHALL record files it cannot read, and not retry them until they change.

#### Scenario: New files after a scan
- **WHEN** a scan adds files
- **THEN** their media info is read in the background, and the overview's analysed count grows

### Requirement: Plays are recorded
Progress reports SHALL record plays. A report within 30 minutes of the previous one for the same person and item continues that play: it adds the time watched, never more than the time that passed. Otherwise it starts a new play.

#### Scenario: Watching a film in one sitting
- **WHEN** a person watches 40 minutes of a film with regular progress reports
- **THEN** one play of about 40 minutes is recorded

#### Scenario: Coming back the next day
- **WHEN** the same person resumes the film the next day
- **THEN** a second play is recorded

### Requirement: Activity statistics
`GET /api/v1/stats/activity?days=N` SHALL return, for administrators only:
- who is playing now (progress reported in the last minute), with direct play or conversion;
- plays and hours per day for the last N days (default 30, at most 365);
- the most watched titles, with episodes counted under their show, and the people who watched most.

#### Scenario: Something is playing
- **WHEN** a person is watching an episode
- **THEN** the activity lists them under now playing with the episode and its position

### Requirement: Overview page
The web UI SHALL open a server's administration on an Overview page showing these statistics, with the totals first, then Recently added and Needs attention, then activity, libraries and disks, quality, most watched and insights. Every panel SHALL be readable without charts (values written as text) and usable with a D-pad.

#### Scenario: Open a server
- **WHEN** an administrator selects a server in the sidebar
- **THEN** the Overview page shows its totals, quality, activity and insights

#### Scenario: Something to fix
- **WHEN** a film is unmatched
- **THEN** Needs attention lists it near the top of the Overview, linked to its page
