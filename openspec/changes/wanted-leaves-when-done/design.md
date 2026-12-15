## Context
`monitor::targets` already gives each target's status (`missing`, `downloading`, `available`, `upgradable`). `import::import` publishes `wanted.changed` after each import. Removing a wanted entry (`DELETE FROM wanted`) cascades to its episodes and searches, and sets `downloads.wanted_id`, `imported_files.wanted_id` and `requests.wanted_id` to null.

## Decisions
- **Delete, don't hide.** A hidden flag would need every query and the list to skip it, and re-adding the title would answer 409. Deleting matches removal by hand, and the title can be wanted again later.
- **One function** `monitor::finish_if_done(state, wanted_id)`: loads the entry, runs `targets`, deletes when the rule holds, publishes `wanted.changed`. Called at the end of `import::import` (after `imported_at` is saved) and for every entry at each RSS pass, after the daily refresh of stale entries (a show's episodes and `ended`). Albums already out are never refreshed, so the check can't ride on the refresh alone.
- **Shows:** a new column `wanted.ended INTEGER NOT NULL DEFAULT 0`, set from TVmaze's `status == "Ended"` when episodes are saved (on add and refresh). Unmonitored episodes don't hold a show back; a show with no monitored episode never leaves on its own (the owner chose "none").
- **Movies with monitor `none`** are treated the same: available means done.
- **Downloads page:** the "Not in a library yet" branch applies only when the download is not imported.

- **Upgrades after leaving.** `imported_files.wanted_id` becomes null when the entry goes, and upgrades found older imports only by it: a title wanted again for a better copy would keep both. `imported_files.title_key` (`kind:provider:provider_id`, unique per wanted title) records the title too, and `remove_older` matches either.

## Risks
- Owners who used the list to see what they got lose that view; the library and the Downloads page ("Added to …") still show it.
