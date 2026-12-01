## MODIFIED Requirements

### Requirement: Import finished downloads
When a download linked to a wanted entry finishes, Lithium SHALL import it into the entry's library:
- the largest video file for a movie;
- each video file matching a targeted episode for a show;
- matching subtitles in both cases.

Lithium SHALL hard-link files when possible and copy them otherwise. It SHALL never move or change the downloaded files.

After the import, Lithium SHALL index the folders the import touched (the new files', and those of older versions it removed), without scanning the rest of the library. It SHALL then match the new item by the wanted entry's provider id.

#### Scenario: Movie imported while seeding
- **WHEN** a linked movie download finishes
- **THEN** the video appears in the movies library under `Title (Year)/`, the download keeps seeding from the unchanged source, and the wanted movie becomes available

#### Scenario: Season pack
- **WHEN** a season pack with three episodes finishes
- **THEN** each episode is imported under `Show/Season 01/` and matched to its episode
