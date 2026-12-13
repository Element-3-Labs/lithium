## Context
Every app gets subtitles from one route, `GET /playback/{session}/subtitles/{name}.vtt`: an external file is converted with FFmpeg, an embedded track is extracted once and cached, and `shift_vtt` takes the session's start off every cue. Apple TV draws cues itself from that VTT; the web uses `<track>`; Android TV's ExoPlayer reads the same URL.

## Decisions
- **Applied on the server, in the one route.** `shift_vtt(vtt, start, offset, speed)`: each time `t` becomes `t × speed + offset − start`; a cue moved before the start is dropped. External files are converted from 0 and retimed like embedded ones. Every app gets the timing with no player code for applying it.
- **Stored per file and track**: `subtitle_timing(file_id, track, offset_ms, speed, source)`, `track` = `d<subtitle id>` (downloaded), `s<file name>` (next to the video), `e<stream>` (embedded): stable when other subtitles are added. A downloaded subtitle's row goes with it. `source` is `synced`, `hand`, or `unmatched` (a sync that found nothing: stored so the track isn't synced again each time it is chosen).
- **Addressed through the session's track**: `GET/PUT/DELETE /playback/{session}/subtitles/{name}/timing` and `POST …/sync` (`{ again }`), signed in, only for the session's own user and a library file. The player already knows `{name}`; the server maps it to the stored key.
- **Synced when chosen, not after a download.** Choosing an external subtitle (downloaded or next to the video) that has no timing yet syncs it; the player shows "Syncing subtitles to the voices…" at its top right, then the outcome for a few seconds. A sync that ends within 0.3 s shows nothing. Embedded tracks are made for the file and aren't synced unless asked. `POST …/sync` returns the stored timing unless `again`.
- **Live in the player by reloading the track**, not by moving cues in the client: each change bumps a version the track URL carries (`?v=<n>`), so the retimed VTT is fetched again (one small request). The web changes `<track src>`, Apple TV fetches it again. Presses are saved after 0.4 s without another.
- **Sync to the voices, in plain Rust, no new dependency, and cheap**: only two short windows are decoded, never the whole film.
  - 180 s from just before the first cue, plus 120 s at 80 % of the last cue when the film is at least 15 min long (a short film is read whole). FFmpeg decodes each with a fast seek to 16 kHz mono PCM on a pipe: a film on a network share is read only around those points.
  - Speech: log energy over 10 ms frames, above the midpoint between the window's 20th and 90th percentiles; gaps under 300 ms filled.
  - Cues: 1 where a cue is shown, from the original file times.
  - Each window: correlation of the two curves over ±120 s in 100 ms steps, then ±0.3 s in 10 ms steps. A window counts only when its peak stands out (z-score ≥ 4 and 15 % above the next best peak more than 1 s away).
  - For speed 1 and each frame-rate ratio (25/23.976, 23.976/25, 24/23.976, 23.976/24), the windows must agree within 0.3 s; the best agreeing speed wins.
- **Runs one at a time** (a semaphore).

## Risks / Trade-offs
- Music or noise under dialogue can confuse the energy-based speech detection; the agreement between windows guards against a wrong answer, which then changes nothing.
- A subtitle with whole scenes cut or added (a different cut of the film) can't be fixed by one offset and speed. The windows then disagree, and nothing changes; the viewer can still nudge it.
- `shortcut:` Android TV's own player has no timing control; it would need one in `PlayerActivity`.
