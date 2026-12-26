## Why

The server keeps its log lines in memory only: the last 5,000, about 14 hours on a busy server. When the person asked why the Apple TV showed a loading spinner the evening before, those lines were already gone, and nothing anywhere recorded the spinner itself: the server saw every segment served at once, the player never said it waited. The spinner came on the home network, where the server reads every file from a NAS over SMB. Playback is the main feature: a wait must leave evidence that outlives the evening (FR-8 streaming, FR-14 server runtime, W-x Logs page).

## What Changes

- The server writes every line it logs from INFO up to one file per day in its data folder (`logs/lithium-YYYY-MM-DD.jsonl`, the server's local date) and deletes the files older than 14 days.
- `GET /api/v1/server/logs/days` lists the days kept; `GET /api/v1/server/logs?day=YYYY-MM-DD` returns that day's lines from its file. Without `day`, the live lines as today.
- The Logs page gets a day choice: "Live" (as today) or one of the days kept, read whole from its file.
- Every video player says when it had to wait for data: `POST /api/v1/playback/{session}/waits` (authorized by the session id, like the stream) with how long, why (start, seek, stall), where, how much was loaded ahead, and whether the stream was reopened. The server logs each as a warning (a stall) or an info line (a start or a seek), with the session's file, person, method and the address the device used.
- The server logs a warning for every read from a network share (opening a file or reading a piece of it) that takes over 2 seconds, with the share, the file and how long it took: on a home network, a NAS waking its disks or a slow SMB answer is the first suspect for a wait.
- Players that report: the web player (browsers, desktop, Tizen, webOS, Xbox, iPhone app), the Apple TV and the Android TV player.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `server-runtime`: logs are also kept on disk for 14 days, and readable by day.
- `streaming`: players report the waits, and the server logs them.
- `web-ui`: the Logs page reads past days.

## Non-goals

- A setting for how long logs are kept: 14 days covers "what happened last week", and the files are small (a few MB a day).
- Sending logs anywhere off the server.
- Fixing the waits themselves: that's `appletv-read-ahead`.

## Impact

- `crates/lithium-server`: `logbuffer.rs` (a file sink), a new `logfiles.rs`, `api/logs.rs`, a new waits endpoint in `api/stream.rs`, `lib.rs` (`init_logging`).
- `apps/web`: Logs page, `MediaPlayer.tsx` (wait reports).
- `apps/appletv`: `app/play/[file].tsx` (wait reports).
- `apps/android`: `PlayerActivity.java` (wait reports).
- Website: the Logs entry says 14 days.
