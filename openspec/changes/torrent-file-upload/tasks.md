## 1. Server
- [x] 1.1 `torrents::magnet_of(bytes)`: a magnet link (hash, name, trackers) from a `.torrent` file, with a unit test
- [x] 1.2 `POST /api/v1/downloads/torrent`: raw `.torrent` body, admins, 10 MB limit, 201 / 400 / 409
- [x] 1.3 Integration test: upload a seeded torrent, a duplicate (409) and junk (400)

## 2. Web
- [x] 2.1 Regenerate the API client
- [x] 2.2 Downloads page: "Upload .torrent" button, then the destination dialog

## 3. Confirm first, drop anywhere
- [x] 3.1 `POST /api/v1/downloads/torrent/inspect`; destination in the upload's query; tests
- [x] 3.2 Downloads page: links and files open the dialog first; Download / Download without adding / close
- [x] 3.3 Drop anywhere: a window overlay, then the Downloads page and its dialog (admins only)
