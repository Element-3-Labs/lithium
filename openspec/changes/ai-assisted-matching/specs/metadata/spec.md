# Spec Delta

## ADDED Requirements

### Requirement: AI-assisted matching
When a model helps matching and the provider search for a movie, show, artist or album finds no candidate that scoring picks, the server SHALL ask that model once for what to search.
- **What it sends:** the kind, the library's name, the last two folders and the name of one of its files, and what was parsed from the file name. It sends nothing else from the library.
- **What it gets back:** a title and optional year (movies, shows), an artist name (artists), or an artist and album title (albums).
- **The second search:** the server SHALL search the provider with the answer and apply the usual scoring.
  - A clear pick SHALL be matched.
  - An unclear one SHALL be matched as doubtful, with the note "Found by AI (<model name>) from the file name", and listed in `GET /matches`.
  - No pick, an empty answer, or an answer that doesn't fit the expected shape SHALL leave the title `unmatched`.
- **When the model fails:** a model error (unreachable, rate limited, refused) SHALL leave the title `unmatched` and log the reason. It SHALL NOT fail the scan.
- **Once per title and model:** a title SHALL be sent to a given model at most once, unless an admin asks again.
- **Asking again:** `POST /api/v1/matches/ai/run?library=` SHALL queue the unmatched titles, in the background, for the chosen model, even those it already saw, and answer how many it queued. With no model chosen it SHALL respond `400`.
- **No model chosen:** matching SHALL behave as without this requirement.

#### Scenario: A file name the providers don't find
- **WHEN** Claude helps matching and an album "150.900 Cd 2" by "Fauve" finds nothing on MusicBrainz
- **THEN** Claude answers artist "Fauve", album "150.900"; MusicBrainz finds it and the album is matched

#### Scenario: Not twice
- **WHEN** the same unmatched title is refreshed again with the same model
- **THEN** the model is not called again and the title stays unmatched

#### Scenario: The model is down
- **WHEN** the chosen local model doesn't answer during a scan
- **THEN** the scan finishes, and the titles it couldn't place are unmatched
