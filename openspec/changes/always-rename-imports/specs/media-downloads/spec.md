## ADDED Requirements

### Requirement: Downloads are always renamed
Every imported download SHALL be named with the naming templates (the library's own, else the server's), in every library. There SHALL be no option to keep release names.

#### Scenario: A movie is imported
- **WHEN** a finished movie download is imported
- **THEN** its file is named by the movie template, e.g. `The Matrix (1999)/The Matrix (1999) - Blu-ray 1080p.mkv`

#### Scenario: The name reads back
- **WHEN** a renamed file is scanned
- **THEN** its quality is read from the name as it was imported (Blu-ray stays Blu-ray)
