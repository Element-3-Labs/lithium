## Why
The pill at the top right shows a job's time left only once the server knows its pace. During an AI match run, the Matches page showed "171 titles left · 14 min left" while the "Matching titles" pill showed no time: the matching job counted its progress only at the start of each batch of 50 titles, and a slow model makes a batch last minutes. Runs that stop and start again started their pace from zero, and jobs of one long item (a model download, an optimized version) never had a pace at all.

## What Changes
- Matching and looking for wrong matches count each title as it's done, not each batch.
- A run that ends with items left and starts again within 10 minutes keeps its pace.
- A job of one long item counts how far along that item is: the bytes of a model download, FFmpeg's progress on an optimized version.
- The pill, the Jobs page and the Lithium Server app's Jobs tab all read the same `eta_seconds`, so they show the same time. The API is unchanged.

## Capabilities
### Modified Capabilities
- `server-overview`: running jobs say their time left.

## Impact
`crates/lithium-server/src/jobs.rs`, `metadata/mod.rs`, `api/models.rs`, `optimized.rs`; e2e `apps/web/tests/e2e/matching.mjs`. Syncing with Plex, Jellyfin or Navidrome and a backup's database copy still have no time left (nothing counted ahead).
