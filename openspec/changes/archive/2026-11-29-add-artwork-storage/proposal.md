# Proposal: add-artwork-storage

## Why

Owners want to choose where downloaded artwork lives, per library:
- on the server (today);
- next to their media, so other players like Kodi and Jellyfin see it;
- not at all, fetched when shown.

Stored artwork should be compressed to a quality they pick. They may also want Lithium to write `.nfo` files for other players. Switching must move existing artwork accordingly.

## What Changes

- **Per-library artwork storage** (`cache` default, `media`, `none`), with a background migration when it changes.
- **Compression** of stored artwork (cache and media): JPEG at a per-library quality (default 85), with sizes capped, or "keep originals". Changing the quality re-downloads and re-encodes.
- **Optional NFO writing** per library.
- **Safety:**
  - Writing into media folders requires opting in, after a write check.
  - Lithium only writes where no file exists, records every file it writes with its hash, and only ever changes or removes those files, and only while they are unchanged.

## Capabilities

### New Capabilities
- `artwork-storage`: storage modes, compression, migration, NFO writing.
