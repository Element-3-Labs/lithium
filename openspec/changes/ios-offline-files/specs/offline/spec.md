## ADDED Requirements

### Requirement: The iPhone and iPad app's own files
The iPhone and iPad app SHALL keep offline copies as files in its own folder, kept out of iCloud backups,
downloaded by the app (resuming a cut download) and played from there. It SHALL NOT keep them in the web
view's storage.

#### Scenario: A movie kept offline on an iPhone
- **WHEN** a person keeps a movie offline in the iPhone app, and it finishes downloading
- **THEN** the movie plays from the iPhone with no network
