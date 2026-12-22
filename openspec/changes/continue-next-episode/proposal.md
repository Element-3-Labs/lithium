## Why
Once an episode is finished, its show leaves Continue watching until the next one is started, though the person is still watching it. The next episode is only in "New episodes for you".

## What Changes
- `GET /me/continue` also lists each show being watched by its next episode (`up_next` on the show's item), sorted by when it was last played.
- The tile says "Next: S01E04 · <title>" and opens the show page, whose Play button plays that episode. Web and Apple TV.
- The show stays in "New episodes for you".

## Capabilities
### Modified Capabilities
- `playback-state`: Continue watching lists the shows being watched by their next episode.

## Impact
- Server: `api/playback.rs` (`continue_watching`), `api/home.rs` (`next` shared), `api/items.rs` (`Item.up_next`, `UpNext`); API client regenerated.
- Web and Apple TV `PosterTile` captions.
- Website: the discover feature page and the catalog.
- e2e: `apps/web/tests/e2e/home.mjs`.
