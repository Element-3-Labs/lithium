## MODIFIED Requirements

### Requirement: Wanted status
Each wanted movie and episode SHALL report `missing`, `downloading`, `available` or `upgradable`. The status SHALL come from:
- the library item with the same provider id;
- the quality of its file compared to the profile's cutoff;
- linked downloads that have not failed and are not yet imported.

A target whose status is `downloading` SHALL also say where its download is, as a stage: `queued` (waiting for a slot or its first peers), `downloading` (with its progress), `paused`, `stalled` (no peer for 30 minutes or more), `importing` (finished, being added to its library) or `import_failed` (finished, adding it failed, with the error), with the library it goes to. A show's entry SHALL carry one aired, monitored episode's download, a failed import first. The Wanted pages SHALL show these in words, never "Downloading" for a finished download, and a failed import SHALL show its error with a way to try again.

#### Scenario: Below cutoff
- **WHEN** the library has the movie in 720p and the profile's cutoff is 1080p
- **THEN** the movie is `upgradable`

#### Scenario: Imported
- **WHEN** a linked download finished and was imported
- **THEN** the target's status comes from the library file, no longer from the download

#### Scenario: Finished, not yet imported
- **WHEN** a linked download finished and its import hasn't run yet
- **THEN** the movie stays `downloading`, its stage is `importing`, and its tile reads "Downloaded, adding to" its library

#### Scenario: Import failed
- **WHEN** a linked download finished and its import failed
- **THEN** the movie stays `downloading` (it isn't grabbed again), its stage is `import_failed` with the error, its tile reads "Couldn’t add to" its library, and its page shows the error with Try again
