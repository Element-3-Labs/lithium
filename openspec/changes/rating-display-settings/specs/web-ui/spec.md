## ADDED Requirements

### Requirement: Rating display settings
Score chips SHALL show each source as a small icon drawn for Lithium (not a provider's logo) followed by the score: IMDb, Rotten Tomatoes (a tomato at 60% or more, a splat below), Metacritic (coloured by score), TMDB and TVmaze. A source without an icon SHALL keep its name. Each chip SHALL still name its source to screen readers. Settings → Appearance SHALL have a "Ratings" section, saved on the device:
- "Rating icons", on by default; off, chips show source names as before;
- "Sort by rating uses": Best score (default), TMDB, IMDb, Rotten Tomatoes or Metacritic. A library's "Rating" sort SHALL use the chosen source, and its label SHALL name it, e.g. "Rating (IMDb)".

#### Scenario: Icons by default
- **WHEN** a person opens a title with IMDb and Rotten Tomatoes scores on a device that never changed the setting
- **THEN** the chips show the IMDb icon and the tomato with their scores

#### Scenario: Sorting by one source
- **WHEN** a person picks IMDb under "Sort by rating uses" and sorts a library by rating
- **THEN** titles are ordered by their IMDb score and the sort reads "Rating (IMDb)"
