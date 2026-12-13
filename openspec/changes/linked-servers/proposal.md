# Proposal

## Why

Two friends who each run Lithium want each other's films and shows without copying files or downloading them twice. Today a friend's server can only be shared person by person (friend invites, G8 and W4), and no app can play through those connections, so the apps hide them (`hide-friend-servers`).

The owner wants the link to work between the **servers** instead:
- their admin links once, and decides which of their own people see the friend's titles;
- for those people nothing changes: the friend's titles are in their usual libraries, play like their own, and their watch history stays at home.

## What Changes

- **Server link codes.** An admin makes a single-use link code that names:
  - the libraries it shares;
  - optionally, a maximum number of simultaneous streams and a bitrate cap.

  The other server's admin pastes it; the two servers link over iroh. The sharing server holds one account for the whole linked server ("Olivier's server"), always role `user`, never one per person.
- **Linked titles in your libraries.** The linking server copies the friend's catalog into its own:
  - each of the friend's libraries goes into one of its libraries of the same kind, or into a new one ("Films · Den");
  - a title that matches one of its own (by TMDB id, else by IMDb or TVDB id) becomes the same title, with the friend's file as one more source;
  - the copy follows the friend's changes.
- **Access stays local.** The linking server's own library access, profiles and parental limits decide who sees linked titles. Progress, watched, ratings and Continue watching are kept on the linking server.
- **Playing a linked source:**
  - the linking server opens the playback session on the friend's server and gives the app that session's URLs;
  - the app streams directly from the friend's server, or through the linking server when it can't reach it;
  - the source to play is the best one by default, and a person can choose it (labelled with the server's name).
- **The sharing side controls the link:**
  - which libraries are shared;
  - the stream maximum and the bitrate cap;
  - the link's activity (streams and titles, never people);
  - removing the link. Either side can remove it.
- **Web UI:**
  - Server → Linked servers: make a code, link with a code, map libraries, limits, activity, remove;
  - source labels in the title's source picker and the player.
- **Apple TV:** the source label. Playback needs no change, as sessions come from the home server.
- **Docs:** the sharing page explains linked servers, and who answers for what.

## Non-goals

- Person-by-person friend invites in the apps: they stay hidden (`hide-friend-servers`).
- Keeping a friend's titles offline, or copying their files to your server.
- Sending requests to a friend's server, and watching together across servers.
- Linking music libraries: movies, shows and other videos only in this change.
- Telling the sharing server which person watches.

## Capabilities

### New Capabilities
- `linked-servers`: linking two servers, the copied catalog and its mapping and merging, playback of linked sources, the sharing side's limits and activity, and removing a link.

### Modified Capabilities
None. Library access, profiles and playback state already work on the linking server's own items, and linked titles are such items.

## Impact

- **Server (`crates/lithium-server`):**
  - new migration: links, link codes, the library mapping, linked sources;
  - `api/federation.rs` (redeeming over iroh, reused);
  - `remote.rs` `Remote::request` (calls over iroh);
  - playback (`api/playback.rs`, `api/stream.rs`): a linked source, the stream maximum and the bitrate cap;
  - items and search (linked sources in `ItemDetail.files`);
  - a new catalog-copy job;
  - `openapi.json` and `packages/api-client` regenerated.
- **Web (`apps/web`):** a Linked servers page in server settings; `SourcePicker.tsx` and the player show a source's server.
- **Apple TV (`apps/appletv`):** the source label.
- **PRD:** G8 (sharing with friends), W3 and W4 (users, sharing), FR-1 (libraries and sources), FR-4 (streaming), FR-15 (multi-user state). The PRD's sharing section gets the server-level model.
- **Tests:** `crates/lithium-server/tests/it/linked.rs`; e2e `apps/web/tests/e2e/linked-servers.mjs`; a step in `appletv.mjs`.
