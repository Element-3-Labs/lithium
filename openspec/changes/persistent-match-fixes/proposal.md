## Why
A match fixed by hand ("Fix match", "Use …") or confirmed ("Looks right") lives only in the server's database. It is lost when:
- a folder is renamed outside Lithium;
- the library is added again;
- the database is lost;
- another app reads the folders.

A person's own `.nfo` with a wrong id even undoes the fix on the next scan.

## What Changes
- **NFO next to the media:** fixing or confirming a match saves its provider ids there, the place Lithium, Kodi, Jellyfin and Emby all read:
  - **No NFO yet (or only Lithium's own):** Lithium writes one. It's the full NFO when the library writes NFOs, otherwise a small ids-only file, which is kept even with NFO writing off.
  - **The person's own NFO:** only its id elements are replaced; every other line stays as written.
  - **A folder that can't be written:** the fix stays on the server, and the person is told.
- **Music:** `artist.nfo` and `album.nfo` (Kodi format, MusicBrainz ids) are read and written, so music fixes persist too.
- **API:** `ItemDetail.match_saved_to` names the NFO holding the fix.

## Capabilities
### New Capabilities
None.

### Modified Capabilities
- `artwork-storage`: NFO writing; Only Lithium's own files are changed (the ids exception).
- `metadata`: Refresh and manual match.
- `local-media-info` (or library scanning): music NFOs are read.

## Impact
- **Server:**
  - `metadata/nfo.rs` (`ids_nfo`, `set_ids`, music ids);
  - `library/local.rs` and `library/artwork.rs` (music NFOs);
  - `metadata/mod.rs` (`save_fix`) and `metadata/storage.rs` (`nfo-ids` kept);
  - `api/items.rs` (`match_saved_to`);
  - migration `0033_match_saved.sql`. `seekable-hls` moves to `0034`.
- **Web:** fix and confirm toasts; the library settings help text.
