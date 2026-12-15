## 1. Server
- [x] 1.1 `playlists::follow_order`: the listed items first in their order, the others after in theirs
- [x] 1.2 The Plex sync calls it after adding new entries, and stamps the playlist when it moved

## 2. Tests and docs
- [x] 2.1 `tests/it/connections.rs`: a playlist reordered in Plex is reordered in Lithium, a Lithium-added song stays last
- [x] 2.2 Docs: copied playlists keep Plex's order
- [x] 2.3 e2e: `apps/web/tests/e2e/plex-sync.mjs`, with a stand-in Plex: the order, a reorder, the override, an address that does not answer
