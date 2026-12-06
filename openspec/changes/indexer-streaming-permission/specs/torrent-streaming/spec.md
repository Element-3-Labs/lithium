## ADDED Requirements

### Requirement: Indexers that forbid streaming
The server SHALL refuse `POST /api/v1/downloads/{id}/playback` with `409` when the download hasn't finished and its indexer doesn't allow streaming. A finished download SHALL play as before. The download list SHALL say whether each download's indexer allows streaming (`streaming_allowed`). The web app SHALL disable Play on such unfinished downloads and say why.

#### Scenario: Playing an unfinished private download
- **WHEN** an admin plays a download that is 30% done, from an indexer that doesn't allow streaming
- **THEN** the server responds `409`, saying the indexer doesn't allow streaming until the download has finished

#### Scenario: Playing it once it has finished
- **WHEN** the same download has finished
- **THEN** it plays
