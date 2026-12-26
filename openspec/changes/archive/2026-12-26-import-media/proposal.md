## Why
Some downloaded media, documentaries above all, isn't on TMDB. The only way in was to copy files into a library folder by hand, name them well, and hope the scan didn't take them for another film. The owner wants to add a file from their computer and get something clean in the app and on the disk.

## What Changes
- "Import media" (owner and admins): files from the computer are uploaded into a movie, show, music or home video library. Each title is matched (TMDB, TVmaze, MusicBrainz), joined to a show or an album the library has, or described by hand: title, year, date, tagline, summary, genres, studios (artist for an album), a poster, and each episode's or track's number and title.
- The files are named and filed as downloads are. What was described by hand is kept in an NFO (`<lockdata>true</lockdata>`) and a poster beside the media; an album's tags are written in the server's copy.
- An NFO that is locked and has no ids is never searched for with a provider: a documentary can't become another film. "Edit info" keeps an NFO written this way in step.
- The files upload while the form is filled in, in pieces: an upload goes on after a cut, a reload or a restart of the server, and with the dialog closed (a pill shows it).
- Videos and music dropped on the window open the import; `.torrent` files work as before.
- **Desktop app and browser only**, as decided with the owner: phones, TVs and Apple TV don't have the files, nor the library settings.

## Impact
- Server: `library/upload.rs`, `api/imports.rs`; `metadata/nfo.rs` (writing, `lockdata`), `metadata/mod.rs`, `metadata/storage.rs`, `api/edits.rs`, `library/scan.rs` (a changed NFO of a home video is read again). No migration. Tests in `tests/it/imports.rs`.
- Web: `components/import/`, `lib/mediaImport.ts`, `lib/importFiles.ts`; `MatchResults` and `MetadataFields` shared with "Fix match" and "Edit info"; `TorrentDrop`, `JobsPill`, the library pages.
- e2e: `apps/web/tests/e2e/import-media.mjs`; `torrent-drop.mjs` updated.
- Website: the catalog's Library section, the library feature page, a docs page.

## Not included
Files already on the server's disk (a library folder covers them), a backdrop or cast by hand, several files as parts or versions of one movie.
