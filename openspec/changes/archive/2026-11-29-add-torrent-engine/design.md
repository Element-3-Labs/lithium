# Design: add-torrent-engine

- **Engine:** `acquire::torrents::Engine` wraps `librqbit::Session`. It is created lazily (`OnceCell`) on first add, or at startup when the `downloads` table has unfinished rows. Session options:
  - default output folder: the downloads folder;
  - JSON persistence in `<data>/torrents`, with fastresume;
  - listener on `0.0.0.0:<port>` with UPnP;
  - `bind_device_name` when an interface is set.
  - Tests turn off DHT, trackers, UPnP and LSD, and connect to a local seeder through `initial_peers`.
- **Table:** `downloads(id, info_hash UNIQUE, name, release_title, indexer_id, source, save_path, size, state, error, added_at, completed_at)`.
  - `state` mirrors the engine: `downloading`, `seeding`, `paused`, `completed` (stopped after seeding), `failed`.
  - A monitor task every 2 s updates progress-derived state, publishes `download.progress` events while anything is active, and stops seeding at the ratio or time limit.
- **Adding:**
  - A `.torrent` URL is fetched by the server; indexer links carry their key, so the client never sees it.
  - A magnet goes straight to the engine.
  - The info hash comes from the engine, so duplicates are refused with `409`.
- **Settings:** the `settings` table keys `downloads_dir`, `torrent_port` (default 6881), `torrent_interface`, `seed_ratio` (default 1.0), `seed_minutes` (default 0 = no time limit). Changing the port or interface restarts the engine.
