## Why
Downloads are allowed for the whole server and per person; the owner also wants to keep some libraries out of it (for example a library they don't want copied off the server).

## What Changes
- Libraries gain "Allow people to download media" (`allow_downloads`), set in the library dialog.
- **Default: on**, for existing and new libraries, so turning the server switch on keeps working as before; a library opts out.
- A person may download a file only when the server allows downloads, their own permission does, and the file's library does. Admins follow the same rule, as they already do for the server switch.
- Items carry `can_download` (that rule for the signed-in person), so the item menu, the command palette, the title page and its episode rows only offer Download where it works.

## Capabilities
### Modified Capabilities
- `media-downloads`: adds a per-library switch.

## Impact
Migration `0043_library_downloads.sql`; `api/libraries.rs`, `library/mod.rs`, `api/items.rs` (`can_download`), `api/media_downloads.rs` (check); web `LibraryDialog`, `ItemMenu`, `DownloadButton`, the title page; tests.
