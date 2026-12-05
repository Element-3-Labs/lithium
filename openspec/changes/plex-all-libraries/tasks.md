## 1. Server

- [x] 1.1 Drop the `sections` option, its filters in the sync and the playlist choices, `section_choices`, `PlexSection` and the `/integrations/{id}/sections` route
- [x] 1.2 Update `tests/it/connections.rs`: a stored `sections` is ignored

## 2. Web

- [x] 2.1 Remove the "Plex libraries" choice from the Plex card; regenerate the API client
