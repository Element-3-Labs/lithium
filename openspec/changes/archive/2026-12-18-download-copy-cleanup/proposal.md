## Why
A finished download is put in its library by a hard link when both are on the same drive, and by a copy otherwise (another drive, a network share). It then seeds from the downloads folder. Once sharing ends, that copy stays there for good: with a copy, every title takes twice its size.

## What Changes
- Once a download is done sharing (its sharing rules met) and in a library, Lithium deletes its files from the downloads folder. A hard-linked library file keeps its data; a copied one is the only copy left.
- Only when every file imported from it is still in the library (local folder or network share), and never a file that is itself a library file.
- The download stays listed (unless finished downloads leave the list), marked "its copy in Downloads was removed". Play, Resume and Check files again are gone for it: there's nothing left to play or seed.
- Downloads that share forever ("Always"), streams, and downloads not in a library keep their files.
- No setting: it's what everyone wants once the library has the files.

## Capabilities
### Modified Capabilities
- `downloads`: Download control: a download done sharing and imported loses its downloads-folder copy.

## Impact
- Server: a migration (`downloads.files_removed_at`), `acquire/torrents.rs` (event when sharing ends, deleting the files), `acquire/import.rs` (the check), `acquire/monitor.rs` (when to run it).
- Web: the Downloads page (the mark, the actions hidden), the settings' help texts. Downloads and server settings run in the web UI on every platform that has them; Apple TV has no Downloads page.
- Website: the downloads feature page, the docs.
