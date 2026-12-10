# Design

## Server
`connections/override_.rs`:
- `plan` counts per mapped person (`app_connection_users` with a `user_id`) what goes: `states` (`user_item_state`), `plays`, `ratings` (`user_ratings`), `favorites` (Favorites entries), `playlists` (copied, from the connection's `playlist …`/`collection …` marks); for *arr, `wanted` or `artists`.
- `erase` (Plex, Jellyfin, Navidrome): checks the app answers, copies the database (`VACUUM INTO`), then one write transaction:
  - states through `sync::forget_states` (stamps `state:<ref>` deleted, then deletes every copy);
  - `plays` (Plex, if its history option is on) and `user_ratings` of the covered kinds;
  - Favorites tracks through `sync::forget_favorites` (stamps `favorite:<ref>` deleted; not `remove_items`, which unloves on Last.fm);
  - copied playlists through `sync::forget_playlist` (stamps `playlist:<sync_id>` deleted);
  - the marks that would stop a full import again: `favorite <user> …`, `history …`, and playlist marks whose playlist is gone.
- Kinds: Plex `movie`, `episode`, `track`, each part only when its option (watched, history, ratings, playlists) is on; Jellyfin and Navidrome `track`.
- The import afterwards is the usual one: with the state and marks gone, its merge rules bring the app's values as they are.
- `replace_arr`: reads the app's list first (an app that doesn't answer changes nothing), refuses without a library of the kind, copies the database, deletes the `wanted` rows of the kind (or every `monitored_artists`), then `arr::import` of every `monitor`/`want` row with the suggested library and `search = false`.

## Runs
The `Syncer` slot per connection now records whether the run is an override (`AppConnection.overriding`). Plex, Jellyfin and Navidrome overrides run in the background through it (job "Overriding with {name}"), holding the slot from the erase to the end of the import. An *arr override takes the slot for the request. Either way, a run already going gives 409. The result is recorded like a sync's, with an `erased` count.

## Safety copy
`<data>/before-override/<time>-<kind>-<id>.db`; the 3 newest are kept (names sort by time).

## Web
`components/connections/OverrideDialog.tsx`: an `AlertDialog` reading the plan, the per-person lines, where the copy goes, and an input (focused on open, `data-arrival`) that enables "Erase and import" once it matches the connection's name. Cancel reads "Keep Lithium's". The card's status reads "Overriding now…" while it runs, through the page's 2-second polling.

## Limitation
shortcut: no row records where it came from, so a person's state of the covered kinds goes whatever its origin. A source column on `user_item_state`, `user_ratings` and playlist entries would let the override erase only the app's.
