## Context

`acquire/import.rs` `finish` already gathers the folders an import touched (the imported files' folders, plus those of files `remove_older` replaced) and passes them to Lithium's own scanner (`scan_dirs`). `connections/plex.rs` holds the Plex connection: its address, its token (`secret`), and options in a JSON column read through `Options` with serde defaults. The server's own Plex connection is the `app_connections` row with `kind = 'plex'` and no `owner_user_id`. A person's own Plex has one. The Plex card (`PlexSettings` in `pages/server/[key]/settings/connections.tsx`) shows each option as a `Switch` that PATCHes `options`.

## Goals / Non-Goals

**Goals:** after each import, Plex sees the new files within seconds, with the least work for Plex (a partial scan when possible). No new table, endpoint or setting page.

**Non-Goals:** following Plex's scan to its end, or reporting it in the UI. Retrying a request that failed: the next import or Plex's periodic scan covers it.

## Decisions

- **Hook in `finish`, after `scan_dirs`, in a spawned task.** `finish` hands the same `touched` folders and the wanted title's kind to `plex::rescan(state, kind, folders)` through `tokio::spawn`. The import's result never waits on Plex. Errors are logged with `warn!` (connection id and reason). *Alternative:* a listener on the `download.imported` event. That event doesn't carry the touched folders, and the import code already has them.
- **Matching a folder to a Plex library.** `GET {url}/library/sections` returns each library's `key`, `type` (`movie`, `show`, `artist`) and `Location[].path`. A folder is in a library when one of its locations is a path prefix of it, compared by path components, so `/media/Movies2` isn't inside `/media/Movies`. Then `GET {url}/library/sections/{key}/refresh?path=<folder, URL-encoded>`. The requests are de-duplicated per (library, folder).
- **Fallback: a full rescan of the libraries of the same kind.** When no location holds a folder, every library whose `type` matches the title's kind (movie → `movie`, episode → `show`, album → `artist`) gets `GET {url}/library/sections/{key}/refresh`, once per import. *Alternative:* a path-mapping setting. It's one more option to explain for a case the full rescan already handles. Plex's own scan of one library is cheap when little changed.
- **The option.** `Options.rescan: bool` with `#[serde(default = "yes")]`. Connections made before it read as on, with no migration. In the web UI, a new switch in `PlexSettings` under its own heading "After each download" (the existing ones are about "What comes over"). It's labelled "Rescan Plex after each download" and reads `options.rescan !== false`, like the others. Only the server's card has it: the person's own Plex in Watch history (`PlexImport.tsx`) doesn't get it.
- **Requests.** They reuse `plex::get`, which sends the token and client id headers and turns 401/403 into "sign in with Plex again". Plex's refresh answers 200 with an empty body, so a small `send` helper checks the status without parsing JSON.

## Risks / Trade-offs

- [Plex is slow or down] → a spawned task with the shared HTTP client's timeout. The import is already recorded, and the warning names the connection.
- [Many imports at once, e.g. a season pack is one import, but a batch of grabs is many] → each import sends one request per touched folder. Plex queues them, and partial scans are cheap. No debounce (`shortcut:` comment if it shows up as a problem).
- [Different paths make full rescans common in Docker setups] → acceptable. It's still one request per library of that kind, and Plex skips unchanged files.

## Migration Plan

None: the option defaults to on through serde. Rollback is a revert.
