## MODIFIED Requirements

### Requirement: TV shows
In a shows library, each video file with an episode marker (`S01E02`, `s1e2`, `1x02`) SHALL become an episode, under its season, under its show. Inside a season folder (`Season N`, `SNN`, `Specials`), a file name that starts with an episode number (`02 - Title`, `E02`, `Episode 2`) SHALL also be an episode of that folder's season.

The show title SHALL come from the text before the marker. When that is empty, it SHALL come from the show folder: the folder above a season folder, or else the parent folder.

A `Specials` folder or an `S00` marker SHALL map to season 0. For multi-episode files (`S01E01E02`), the first episode number SHALL be used. Other video files SHALL be skipped and counted as unrecognized.

#### Scenario: Episode in a season folder
- **WHEN** `Breaking Bad/Season 1/Breaking Bad - S01E03 - ...And the Bag's in the River.mkv` is scanned
- **THEN** show "Breaking Bad", season 1 and episode 3 are indexed

#### Scenario: Marker without a title
- **WHEN** `The Office (US)/Season 2/S02E01.mkv` is scanned
- **THEN** the episode is indexed under show "The Office (US)", season 2

#### Scenario: Number only, in a season folder
- **WHEN** `Breaking Bad/season 01/02 - Cat's in the Bag.mkv` is scanned
- **THEN** show "Breaking Bad", season 1 and episode 2 are indexed

#### Scenario: Number only, outside a season folder
- **WHEN** `Loose/02 - Title.mkv` is scanned
- **THEN** it is skipped as unrecognized
