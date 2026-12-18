## Why
Ten seconds of a movie put it in Continue watching, and a title counted as watched only at 90% even when the credits had started rolling.

## What Changes
- A movie, episode or video keeps its resume position, and shows in Continue watching, only past 5% of its length and at least 2 minutes. Before that it starts over next time; the play still counts in the history. Songs resume from anywhere, as before.
- A title becomes watched when its credits start (the credits found for Skip credits, when they lie in the last 30%), else at 90% as before.

## Impact
- `crates/lithium-server/src/api/playback.rs` (`record_progress`, `record_offline`); every client follows the server's position, so no app changes. Test servers only: `LITHIUM_RESUME_SECONDS` (the Apple TV e2e, whose film is a minute long).
- Website: the Home section of the Discover page, and its catalog entry.
- E2E: `apps/web/tests/e2e/home.mjs`; scripts that started a resume with a few seconds now use a longer position.
