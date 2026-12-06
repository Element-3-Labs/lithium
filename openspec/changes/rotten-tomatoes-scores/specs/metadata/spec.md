## MODIFIED Requirements

### Requirement: Optional TVDB and OMDb providers
Admins SHALL be able to set a TVDB API key and PIN, and an OMDb API key, in the metadata settings. They are write-only, like the TMDB key.

TVDB SHALL add cast and content ratings for shows with a TVDB id. OMDb SHALL add IMDb, Rotten Tomatoes and Metacritic scores for movies and shows with an IMDb id, in a background pass of its own: titles never scored by OMDb first, then each title again once its OMDb scores are 90 days old. Saving an OMDb key SHALL make every title due again. A details refresh SHALL keep the stored OMDb scores. When OMDb refuses the key or the daily limit is reached, OMDb lookups SHALL pause for 24 hours without failing other metadata, and the pass SHALL resume after the pause. The metadata status SHALL report how many movies and shows with an IMDb id have OMDb scores, out of how many, and until when OMDb is paused; the metadata settings SHALL show it.

#### Scenario: OMDb limit reached
- **WHEN** OMDb answers 401 during the pass
- **THEN** the remaining titles keep their place in the queue, other metadata still runs, and OMDb is not called again for 24 hours

#### Scenario: Refresh during a pause
- **WHEN** a movie with a Rotten Tomatoes score is refreshed while OMDb is paused
- **THEN** it keeps its Rotten Tomatoes, IMDb and Metacritic scores

#### Scenario: Progress
- **WHEN** an admin opens the metadata settings while the pass is under way
- **THEN** the OMDb card says how many titles are scored out of how many
