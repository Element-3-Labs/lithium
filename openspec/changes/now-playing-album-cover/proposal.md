## Why
The server overview's "Now playing" shows an empty square for music: songs have no cover of their own, and only episodes fell back to a parent's poster (their show's).

## What Changes
- A song in "Now playing" shows its album's cover.

## Impact
- `crates/lithium-server`: the activity query in `api/stats.rs`, its test.
