## 1. Monitoring (server)

- [x] 1.1 `wanted::monitor_title`, shared by the switch and the import
- [x] 1.2 Migration `monitored_artists`; `acquire/artists.rs` daily check as `Job::Artists`
- [x] 1.3 `GET`/`PUT /items/{id}/monitoring`, `GET`/`DELETE /monitored-artists`; tests in `tests/it/monitoring.rs`

## 2. Import (server)

- [x] 2.1 *arr connections stop syncing; drop `library_id` and `search` options
- [x] 2.2 `GET`/`POST /integrations/{id}/import`; tests in `tests/it/connections.rs`

## 3. Web

- [ ] 3.1 Monitored switch on title pages (admins)
- [ ] 3.2 Import dialog on *arr cards; the card loses library, search and Sync now
- [ ] 3.3 Monitored artists on the Wanted page
- [ ] 3.4 e2e `arr-import.mjs`; regenerate the API client
