# Design

## Context

See proposal.md for why. What exists that this builds on:
- **Server identity and iroh:**
  - each server's Ed25519 key is its iroh node id (`identity.rs`, `remote.rs`);
  - `Remote::request` sends an HTTP request to another server by key, and the iroh handshake proves both keys;
  - a request that came over iroh carries `RemotePeer` (the verified caller key).
- **Remote accounts:**
  - `users.kind = 'remote'` with `home_key`, `home_uid`, `home_name`, and the unique `(home_key, home_uid)` (migration 0009);
  - always role `user`, enforced by a database check;
  - they get libraries through `library_access` and tokens through `sessions`.
- **Redeeming over iroh:** `api/federation.rs` `join` claims an invite over iroh and returns a token. Invites (`api/invites.rs`) store hashes, expire, are throttled and revocable.
- **Titles matched across libraries by provider id:** `items.external_ids` (`$.tmdb`, `$.imdb`, `$.thetvdb`), indexed for top-level titles (migration 0050). This is already used to match a streaming library's title with a person's own copy (`api/items.rs` `stream_state`).
- **Titles without a local file already exist:** a streaming library's titles play through the torrent engine (`api/stream_items.rs`), into the usual playback session.
- **Playback session URLs are public:** the unguessable session id is the authorization (`stream::session_file`, `api/mod.rs`). So a session opened on another server can be handed to an app as it is.
- **Choosing a version:** the web's `SourcePicker.tsx` chooses among a title's sources.
- **Secrets at rest:** `share/secrets.rs` encrypts stored credentials.

## Goals / Non-Goals

**Goals:**
- One link per pair of servers; nothing per person crosses servers.
- Linked titles are ordinary titles of the linking server: library access, profiles, parental limits, search, Home rows and watch state work unchanged.
- The stream goes from the sharing server to the app whenever the app can reach it.

**Non-Goals:**
- A federation protocol for servers other than Lithium.
- Music libraries (later: their tracks would need matching by MusicBrainz ids and their own picker).
- Relaying through a third server, or any central Lithium service.

## Decisions

### 1. The link account reuses remote accounts
- On the sharing server, a link is a remote account with `home_key` = the linking server's key and `home_uid` = `link`, named after the linking server.
- A new table `server_links` on the sharing side holds that account's id, its limits (`max_streams`, `max_bitrate`), and when it was made.
- Library grants stay in `library_access`, so everything that checks access works as is.

**Alternative:** a new account kind. Rejected, because every access check would need it.

### 2. Link codes are invites of a new kind
- Link codes go into the `invites` table with `kind = 'link'`. They keep its hashing, expiry, throttling, listing and revocation.
- Codes are made and listed at `/api/v1/server-links/codes`, and revoked with the invites' `DELETE /invites/{id}`. Invite lookups take a kind, so a link code can't be used as a person invite, nor the reverse.
- Redemption is a new route beside `federation::join`: `POST /api/v1/federation/link`, over iroh only. It reads the caller's key from `RemotePeer`, never from the body.
- Both the request and the reply carry `link_version` (1). A mismatch fails with a message naming the server to update.

### 3. The linking side stores the link and its libraries
New tables:
- `links` (routes `/api/v1/linked-servers`, as `/links` is device linking): the other server's key, names, its token (encrypted with `share/secrets.rs`), its address when it has one, status (`active`, `unreachable`, `removed`), and last check.
- `link_libraries`:
  - `link_id`, the remote library id, name and kind;
  - `target_library_id`: an own library, a library made for it, or NULL for "not shown".
- `linked_sources`, the linked counterpart of `media_files`:
  - `item_id` (the local title or episode) and `link_id`;
  - `remote_item_id`, `remote_file_id`, `link_library_id`;
  - quality: `width`, `height`, `hdr`, `audio`, `size`, `length`.

Linked titles are rows in `items`, created or matched by the catalog job. A matched title only gains `linked_sources` rows; its `library_id` stays.
- An unmatched title gets `library_id` = the target library, and has no `media_files`.
- A library made for a link is an ordinary library with no folders and a `link_id`, so the folder scan never touches it.

**Alternative:** query the friend's server live at each browse. Rejected:
- every page would depend on the friend's server being up and quick;
- search, Home rows, parental limits and sorting would need merging at read time.

### 4. Catalog copy: a job per link
`linked::sync(link)` runs at link time, when a library's place changes, on `POST /linked-servers/{id}/sync`, and every minute from a background loop.
- Each run reads `GET /api/v1/federation/shared` on the sharing server: its name, its direct address, the libraries shared with the link, and a **stamp**. The stamp changes with any added, removed or rematched file and any change of the shared libraries.
- A new stamp (or every 6 hours) copies the mapped libraries in full through `GET /api/v1/federation/catalog?library=&after=`. It is paged by item id and returns titles with `external_ids`, `provider_id`, rating and age, seasons and episodes, and each file's quality (read from its stored probe).
- Polling a stamp replaced following the other server's event stream: it needs no open connection, and a minute meets "within a minute".

**Matching:** by `tmdb`, then `imdb`, then `thetvdb` on top-level titles in any folder library of the same kind, the target first. Episodes match under their show by season and episode numbers.
- A match adds sources.
- No match makes the title in the target library, with the key a scan would give it (`normalize(title)|year`, or the show's name), so a file added later joins it. It is made with `metadata_status = 'pending'` and the friend's `provider_id`, so the metadata pipeline fetches it by id. `sync::apply_pending` then brings back the watch state people had of it.

**Removing:** a source no longer listed is deleted. The scan's `remove_orphans` (which now also keeps titles with linked sources) removes titles left with nothing.

### 5. Files in the API
- `ItemDetail.files` gains linked sources, with `server` (its name), `reachable`, `width`, `height` and `hdr`. Own files get the quality fields too.
- **A linked source's id is the negative of its row id.** `POST /files/{id}/playback`, and casting through the same `start_file`, route a negative id to the linked server. Every app already plays `files[0]`, so the best source plays with no client change.
- With linked sources, files are ordered best first: reachable, then height, then HDR, then the server's own.

### 6. Playback of a linked source
- The linking server checks the person's access to the title (`visible_item`: library and age). Then it calls `POST /api/v1/files/{remote_file_id}/playback` on the sharing server, over iroh, with the link token and the app's body (`lan` cleared).
- **A device plays one thing:** the linked session it had opened before is stopped first, so a seek doesn't count as a second stream.
- **On the sharing side, for a link account** (`linked::admit`, in `start_file`):
  - its active sessions are counted against `max_streams`; one too many gives `429`, shown as "Den is busy: …";
  - `max_bitrate` caps the request's `max_bitrate`;
  - the play is recorded in `link_plays` (the 20 newest) for the activity.
- **The returned session's URLs:**
  - on the sharing server's own address, when its admin set one (`PUT /server-links/address`, `https://` only; CORS already allows any origin);
  - else on `/api/v1/linked-servers/{link}/relay/api/v1/playback/…` of the linking server. That relay accepts only playback paths, and streams the bytes over iroh with Range.
- **Stopping:** `DELETE /playback/{session}` on the linking server forwards the stop when the session is a linked one.

**Alternative:** apps dial the friend's server over iroh themselves. Rejected:
- browsers can't speak iroh;
- the apps would need the link's credentials.

### 7. Choosing a source
The server's order is the default choice. The web title page's "Play from…" lists every file of a title with several, labelled with its server for linked ones. The Apple TV shows the same label in Media info.

### 8. Removing
- **On the sharing side:** deleting a link account deletes its sessions. The linking server's next call gets `401`, and it sets `status = 'removed'` and runs the removal of step 4 for all of the link's sources.
- **On the linking side:** it calls `DELETE /api/v1/federation/link` on the sharing server (best effort), drops the token, and removes the sources the same way.

## Risks / Trade-offs

- [A large friend catalog (thousands of titles, many episodes) makes a long first sync] → paged, resumable on `since`, and titles show as they come.
- [Match errors put a friend's different cut under the same title] → matching is by provider id only, never by name; an unmatched title stays separate.
- [Relaying uses the linking server's upload as well as the friend's] → only when the app can't reach the friend's server; the Linked servers page says when a link has no direct address.
- [The friend's server can't tell which person plays] → by design, said on both admins' pages: the linking server's admin answers for their people.
- [A link token stored on the linking server] → encrypted at rest, `user` role only, revocable from the sharing side at once.
- [Versions drift] → `link_version` in every link call; a mismatch marks the link "needs update", without breaking the server's own titles.

## Migration Plan

- One migration adds `server_links`, `links`, `link_libraries`, `linked_sources`, and `link_id` on `libraries`; it also lets invites have `kind = 'link'`.
- No existing data changes.
- Rolling back is removing the link, which removes every linked source and title.

## Open Questions

- The default stream maximum on a new code: proposed 2, open to change in the code dialog.
