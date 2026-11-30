## 1. Server

- [x] 1.1 Migration `0026_download_destination.sql`; `NewDownload.library_id`; import uses the download's library
- [x] 1.2 Split `create_entry()` from `wanted::add`; `library_id` in `PATCH /wanted/{id}` with the kind check
- [x] 1.3 `POST /downloads` with `library_id` and `title`; `PUT /downloads/{id}/destination`; list rows show their destination
- [x] 1.4 `GET /releases/identify` (parse, then search and rank)
- [x] 1.5 Integration tests; regenerate the API client

## 2. UI

- [ ] 2.1 `DownloadDestinationDialog.vue` (library, identify and search, season and episodes, path preview, "Don't add")
- [ ] 2.2 Open it from Grab in searches and from adding a magnet or `.torrent`; "Choose library…" and the destination on download rows
- [ ] 2.3 Library select on the Wanted page
