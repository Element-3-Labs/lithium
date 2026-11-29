## MODIFIED Requirements

### Requirement: Wanted status
Each wanted movie and episode SHALL report `missing`, `downloading`, `available` or `upgradable`. The status SHALL come from:
- the library item with the same provider id;
- the quality of its file compared to the profile's cutoff;
- linked downloads that have not failed and are not yet imported.

#### Scenario: Below cutoff
- **WHEN** the library has the movie in 720p and the profile's cutoff is 1080p
- **THEN** the movie is `upgradable`

#### Scenario: Imported
- **WHEN** a linked download finished and was imported
- **THEN** the target's status comes from the library file, no longer from the download
