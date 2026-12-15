## Why
When something goes wrong, an admin had to find the server's terminal or service logs to see why. Jellyfin and Plex show their logs in the app. Lithium already kept the last warnings and errors in memory, but only for issue reports.

## What Changes
- The server keeps its last 5,000 log lines from INFO up in memory, next to the warnings and errors it already keeps for diagnostics. Nothing is written to disk.
- Each line has a number that counts up, so a reader can ask only for the new ones. Lines logged inside a request also carry its method and path. Diagnostics keep their lines as before, without the path.
- `GET /api/v1/server/logs?after=<id>`, for admins only, returns the lines after line `id`, oldest first.
- Server → Settings → Server → **Logs**: the lines, newest first, updated every 3 seconds. Filters by level (every level, warnings and errors, errors), by area (the line's `target`) and by words. **Copy** puts the shown lines on the clipboard; **Download** saves them as a text file (in browsers; the desktop app's web view can't save a generated file, so Copy is offered there). The page's own reads are left out of the list.

## Impact
- Server: `src/logbuffer.rs` (a second buffer, line ids, span fields), `src/lib.rs` (`init_logging`), `src/api/logs.rs`. Tests in `logbuffer.rs` and `tests/it/diagnostics.rs`.
- Web: `src/pages/server/[key]/logs.tsx`, `src/lib/logs.ts` (tested in `tests/logs.test.ts`), the Server group in `ServerLayout.tsx`.
- Apps: server settings are in the desktop apps and the browser only; the Apple TV has none.
- e2e: `apps/web/tests/e2e/logs.mjs`.
- Website: the catalog's Server section and the server feature page.
