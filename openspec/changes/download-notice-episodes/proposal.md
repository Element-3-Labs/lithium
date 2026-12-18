## Why
"Download done" names only the wanted title, so three episodes of a show arrive as three identical
"Downloaded Dexter: Resurrection" messages, a few minutes apart.

## What Changes
- "Download done" names what came: the movie, or the show with its season and episodes ("The Wire, S1 E2: The Detail", "The Wire, S1 E1–E3").
- A show's downloads are told together, once none has come in for the quiet window new titles use (10 minutes), and at most 6 hours after the first. A movie is still told at once.
- The same episode imported twice in that time is told once.
- The import records what it brought before a finished show leaves Wanted, so the names aren't lost.

## Impact
- Server: `notify/sources.rs` (`downloaded`, `flush_downloads`), `acquire/import.rs`, migration 0114.
- Website: Notifications docs.
- E2E: `wanted-episodes.mjs` (two episodes, one notice).
