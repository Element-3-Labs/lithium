## Context

`logbuffer.rs` has one `tracing` layer that feeds two in-memory rings: warnings for diagnostics, and INFO+ (with the request span's fields) for the Logs page. `init_logging` installs it with the stdout layer, from `Config` (which has `data_dir`).

## Decisions

- **One JSON line per log line, one file per local day**, `<data_dir>/logs/lithium-YYYY-MM-DD.jsonl`, the same fields as the Logs page's `LogLine` (without `id`; a read numbers them). Local day: "yesterday evening" is one file for the person who asks.
- **Written off the logging path**: the layer hands each line to a bounded channel (`try_send`, dropped when 10,000 wait), and one thread writes them, opens the next day's file at midnight and deletes the files of more than 14 days then and at start. A slow disk never slows a request.
- **Reads**: `?day=` reads the whole file (cut at its last 100,000 lines); the days list gives each day's size. Admins only, as today.
- **Waits are reported by the players, logged by the server**: the player is the only one that knows it waited. `POST /playback/{session}/waits` takes `{ kind: start|seek|stall, waited_ms, position, ahead, reopened }`; the session id authorizes it (an Android `PlayerActivity` has only the stream URL). The server adds the session's file, person, method, and the request's `Host` (which address the device used: home network or remote). A stall is a WARN (it lands in diagnostics too), a start or seek over 1 s an INFO; shorter starts and seeks aren't sent.
- **Player side**: a wait starts on the player's "waiting/buffering" and ends when it plays again (or when it is reopened, `reopened: true`). The Apple TV and the web compute `ahead` from what's loaded past the position when the wait starts.

- **Slow share reads**: `Reader` remembers its path; `reader()` and `Reader::read_at` time themselves and log a WARN past 2 s (target `lithium_server::share`). A NAS waking its disks shows as one such line with the seconds it took.

## Risks

- Disk: about 2–4 MB a day on a busy server, 14 days at most.
- A malformed line in a file (a crash mid-write) is skipped when read.
