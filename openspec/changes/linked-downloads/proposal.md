## Why
A friend's films and music show beside one's own, but leave when the friend's server is off or unlinked. People want to keep what they like, as they would with a torrent.

Implements PRD W4. Replaces the "downloading them" non-goal of `linked-music`.

## What Changes
- The sharing admin can let a linked server download its files: a switch per link, off by default.
- On a title a linked server has and this one lacks, admins get **Download to (their server)**: songs, albums, artists, films, shows, seasons, episodes and other videos. Only what is missing comes.
- Files are named and filed as a torrent import's, with their subtitles, lyrics and cover, on the title already shown: favorites, playlists and progress stay, and so does the title once unlinked.
- The Downloads page lists them beside the torrents, with pause, retry and cancel. A cut or a restart goes on where it stopped.

## Capabilities

### Modified Capabilities
- `linked-servers`: downloading.

## Non-goals
- Replacing a file this server has with the friend's better one.
- Following what the friend adds later.
- Downloading with a friend's account only, without a link between servers.
- A speed limit for these downloads.

## Impact
- Server: migration 0109, `linked/copy.rs`, `api/linked_copies.rs`, the naming part of `acquire/import.rs` shared. API client regenerated.
- Web: title page, item menus, Downloads, Linked servers. Apple TV: title page and menus, with pause, retry and cancel in the dialog (it has no Downloads page).
- Website: the sharing, music, movies and shows pages, the catalog, the servers guide. e2e: `apps/web/tests/e2e/linked-servers.mjs`.
