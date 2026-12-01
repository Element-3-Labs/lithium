## Decisions
- **One server per playlist.** A playlist lives on one server, holds that server's items and is shared with that server's local accounts.
- **Membership rows hold roles and per-person settings.** `playlist_members` has a row for the owner too (role `owner`), so pinning, Home and "seen" are the same for everyone.
- **Roles are ordered** view < add < edit < manage < owner; every endpoint asks for the least it needs. Non-members get `404` (a playlist they don't know of looks missing), members without the role `403`. Admins have no special access to other people's playlists.
- **Visibility is the caller's.** Entries are re-filtered by the caller's library access and age limit on every read, so sharing never shows another library or adult titles to a kids profile. Counts, covers and playable lists use the same filter.
- **Containers expand on add.** An album or artist adds its tracks, a show or season its episodes, in order; duplicates are skipped; a kind the playlist doesn't take refuses the whole request (`422`).
- **Reordering keeps hidden entries in place.** The caller sends their visible entries in the new order; those are laid into the positions they held, so entries hidden from them don't move.
- **New is to the millisecond.** `added_at` and `seen_at` use millisecond times so an item added the second a playlist is opened isn't lost.
- **Covers** are the first four distinct posters (a track or episode without its own uses its album's or season's).
- **Live updates.** Changes publish `playlist.changed {id}`; clients reload their list and open pages.
- **Drag and drop** is shared with the queue panel (`useDragReorder`).

## Shortcuts
- Covers are read with one query per playlist; fine for a person's few dozen playlists.
- Share candidates are the server's local accounts (federated users can't be added).
