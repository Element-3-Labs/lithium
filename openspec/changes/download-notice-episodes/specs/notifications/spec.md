## ADDED Requirements

### Requirement: Downloads are told by title and episode
"Download done" SHALL name the movie, or the show with the season and episodes that came, with the episode's title when only one did. A show's downloads SHALL be told in one notice once none of them has come in for 10 minutes, and at most 6 hours after the first; a movie SHALL be told once imported. An episode imported again before its notice SHALL NOT be told twice.

#### Scenario: Three episodes, one notice
- **WHEN** episodes 1, 2 and 3 of The Wire's season 1 are imported within a few minutes
- **THEN** admins get one "Downloaded: The Wire, S1 E1–E3", 10 minutes after the last

#### Scenario: One episode names itself
- **WHEN** only episode 2 of season 1 is imported
- **THEN** the notice reads "Downloaded: The Wire, S1 E2: The Detail"

#### Scenario: A movie is told at once
- **WHEN** a wanted movie is imported
- **THEN** admins get "Downloaded: Dune" right away
