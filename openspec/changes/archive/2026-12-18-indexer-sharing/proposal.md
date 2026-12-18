## Why
Sharing rules are global (Settings → Downloads → Sharing), with a per-indexer minimum ratio and time hidden in the indexer's "Private tracker" box. Different trackers ask for different things: a private tracker wants long seeding and may cap upload, a public one can stop after a day. Admins want the same sharing choices per tracker as globally.

## What Changes
- Each indexer gets a **Sharing** section in its dialog, with the global card's choices plus one: **Same as Downloads settings** (default), **Until shared once**, **For a day**, **Always**, **Custom**. Custom sets a ratio and a time, and whether **both** are needed (private trackers' minimums) or **either** is enough.
- Each indexer can say whether its finished downloads **leave the list** (same as Downloads settings by default, or yes, or no).
- Each indexer can cap the **upload speed** of its downloads (KB/s; none by default), on top of the global limits.
- The engine sets a torrent's own cap only when it's added, and doesn't keep it across restarts. So Lithium re-adds a capped tracker's unfinished and seeding downloads after a server restart, and when the tracker's cap changes. Their files are checked again first.
- The global Sharing card stays as it is.
- Existing per-indexer ratio and time keep working: they show as Custom with "both needed".

## Capabilities
### Modified Capabilities
- `indexers`: Indexer seeding rules become per-indexer sharing (choices, either/both, leave the list, upload cap).

## Impact
- Server: a migration (3 columns on `indexers`), `api/indexers.rs`, `acquire/torrents.rs` (seeding check, remove when done, per-torrent upload cap and re-adding).
- Web: `pages/server/[key]/settings/indexers.tsx`. Desktop and browser only (server settings). Apple TV and the store apps have no server settings: unchanged.
- Website: the downloads feature page and the catalog.
