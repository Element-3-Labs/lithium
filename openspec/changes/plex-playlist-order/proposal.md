## Why
A Plex playlist copied to Lithium could end up in another order than in Plex: entries a later sync found were added at the end, and a playlist reordered in Plex kept Lithium's old order.

## What Changes
- Each Plex sync puts a copied playlist's (or collection's) entries in Plex's order. Entries added in Lithium stay, after Plex's, in their order.
- A reorder is stamped, so the person's other servers get it.

## Impact
- `crates/lithium-server/src/connections/plex.rs`, `crates/lithium-server/src/api/playlists.rs` (`follow_order`).
- Docs: `apps/site/src/content/docs/connections.md`.
