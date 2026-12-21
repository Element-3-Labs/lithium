## Why

A new episode of a show was told twice (its show "1 new in Séries TV", then "New episode" when its file was replaced), and neither said which episode. Notices should be told once, and say the most specific thing they can.

## What Changes

- New-media notices are worded from specific to generic: "1 new Friends episode" with "S03E10", "1 new System of a Down album", "2 new movies", and only for a mix "N new in <library>".
- A new show or season that came with one episode is told as that episode.
- An episode already told in the last 30 days, found again (its file replaced), isn't told again.

## Impact

- `crates/lithium-server/src/notify/mod.rs` (`NewTitle`, `Listing::words`), `src/notify/sources.rs` (`new_titles`, `new_episodes`).
- Server tests `tests/it/notifications.rs`; e2e `apps/web/tests/e2e/new-titles.mjs`.
- Website: the notifications docs.
