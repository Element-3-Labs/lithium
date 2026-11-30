# Design

## Context

- **One run per session today.** `playback/session.rs` runs one FFmpeg per session from a start position. `command.rs` builds an EVENT HLS run (`-hls_time 4`, fMP4, keyframes forced from 0). `api/stream.rs` serves FFmpeg's own playlists, waiting for the first segment.
- **Timeline.** The timeline starts at the session's start. The client adds `session.start` to the player's time, and subtitles are shifted by `start`.
- **Torrent streams.** They go through the same transcoder with an HTTP input (`api/downloads.rs`, `file_id <= 0`).
- **Existing harness.** `tests/transcode.rs` has an FFmpeg-backed integration harness (skips when FFmpeg is missing).

## Goals / Non-Goals

**Goals:**
- Full-length VOD playlists for library files, with restart on demand at any segment.
- Seek-back served from disk.
- Throttling and pause tolerance.

**Non-Goals:** torrent streams (stay EVENT), Windows throttling, adaptive bitrate, custom player controls.

## Spike results (FFmpeg 9.1, macOS, 2026-11-30)

Test material:
- *10 Cloverfield Lane*: MKV, HEVC Main10 HDR10 4K, AC3 5.1.
- *1917*: MKV, H.264 1080p, AC3 5.1.

Results:
- **S1, copy restart (passed).**
  - A run from 0 and runs restarted at segments 5 and 8 produce segments with the same names and durations (= keyframe gaps), absolute timestamps (`tfdt`), and **byte-identical init segments**.
  - Two traps:
    - FFmpeg moves an input seek back by 3/23 s when the video has B-frames. With copy it then lands one keyframe early, so the restart seeks to `b[n] + 0.15`.
    - Without `frag_discont`, a restarted run's `tfdt` starts at 0, and the absolute offset only lives in the edit list. A shared init can't carry that.
- **S2, transcode restart (passed for libx264 and h264_videotoolbox).** The keyframe expression's `t` counts from the run's first frame, not from the file start. So it must be `expr:gte(t,n_forced*4)`; the run itself starts on the 4 s grid. Segments start at the first frame at or after `4n` (e.g. 12.012 s at 23.976 fps), and the error doesn't accumulate.
- **S3, players.** The test playlist mixed segments from two runs:
  - **hls.js (MSE):** full duration, starts at `EXT-X-START`, crosses the run boundary, and seeks.
  - **WebKit native HLS:** the same when the **media playlist** is loaded directly. Through **any master playlist** it rejects the HEVC remux with "Media failed to decode", with or without `CODECS` (even the exact `hvc1.2.4.L153.90` from `hvcC`) or `VIDEO-RANGE=PQ`.
  - AVPlayer on tvOS and ExoPlayer were not tested (no device); check them in task 8.
- **S4 (passed).** `-hls_time 0` cuts at every keyframe.
- **S5 (passed).** ffprobe's `-select_streams V:0` keyframes equal FFmpeg's cuts.

## Decisions

### 1. Session URL = media playlist
`session_response` returns `…/index.m3u8`. This avoids WebKit's master-playlist rejection (S3) and the codec strings in master playlists. `master.m3u8` stays served for older clients until they update.

### 2. Boundaries and VOD runs
One list `boundaries: Vec<f64>` per session. Segment `n` covers `[b[n], b[n+1])`, and the last one ends at the duration.
- **Transcode:** `b = 0, 4, 8, …`.
- **Remux:** the file's keyframes, with `b[0]` forced to 0 and anything at or past the duration dropped.

`None` means EVENT (no index yet, torrent input, unknown duration).

Arguments for a run starting at segment `n`, built by the pure `command::hls_args` with a `run: Option<usize>`:

```
copy:      -noaccurate_seek -ss {b[n]+0.15 if n>0} -copyts -i IN … -hls_time 0
transcode:                  -ss {b[n] if n>0}      -copyts -i IN … -force_key_frames expr:gte(t,n_forced*4) -hls_time 4
both:      -avoid_negative_ts disabled -fflags +bitexact -hls_segment_options movflags=+frag_discont
           -start_number n -hls_fmp4_init_filename {init.mp4 | init-n.mp4} -hls_playlist_type event …
```

- **Init file:** only the session's first run writes `init.mp4`, which the playlist's `EXT-X-MAP` points to. Later runs write `init-n.mp4`, which is never served.
- **Seek landing:** a copy seek can still land earlier than `b[n]` when the container's index (MKV cues) lacks that keyframe. Before spawning a copy run, the server asks ffprobe where the seek lands (`-read_intervals {b[n]+0.15-0.13}%+#1`, ~0.1 s). It then numbers the run from that keyframe's segment, so names always match content.

### 3. Serving
- **`index.m3u8` in VOD mode:** written by the server (`segments::playlist`). It contains `TARGETDURATION` = ceil(longest segment), `EXT-X-START:TIME-OFFSET={start},PRECISE=YES`, `EXT-X-MAP:URI="init.mp4"`, one `EXTINF` per segment, and `ENDLIST`. It waits (existing loop) for `init.mp4` and segments `s` and `s+1`, where `s = segment_at(start)`.
- **`segNNNNN.m4s` in VOD mode:** records `requested = n`, then `segments::next(n, exists, running, first, produced)`:
  - **Serve:** the segment exists.
  - **Wait:** the conversion is running and `first <= n <= produced + 2`. Poll every 150 ms, for up to 30 s.
  - **Restart:** otherwise, under the session's restart lock (a `tokio::sync::Mutex`, so two requests don't both restart). Then wait.
  - A restart of a session whose conversion was stopped for idleness counts against the conversion maximum (503 when full). A restart while it runs reuses its slot.
  - `temp_file` guarantees a segment file only exists once complete.

### 4. Reaper, produced tracking, throttling
The reaper ticks every second.
- **Produced:** for each running VOD session, advance `produced` while the next segment exists.
- **Throttling:** `segments::throttle(boundaries, produced, requested, paused)` pauses when the newest produced segment ends more than 120 s after the start of the requested one, and resumes below 90 s. Unix: `libc::kill(pid, SIGSTOP/SIGCONT)` (`libc` is already in Cargo.lock; added under `cfg(unix)`). Windows: no-op with a `shortcut:` comment. A segment request always resumes the conversion first.
- **Idle stages:**
  - 60 s: kill the conversion (`SIGKILL` also ends a stopped process) and keep the session and its files.
  - 30 min: remove the session and delete its folder.
  - EVENT sessions keep today's behaviour (removed at 60 s).

### 5. Keyframe index
- **Storage:** migration `0034_keyframes.sql` adds `media_files.keyframes TEXT` (a JSON array of seconds; `'[]'` = can't be indexed). A changed file gets a new row from the scanner, so the index is invalidated for free.
- **`playback/keyframes.rs`:**
  - `parse(csv)`: pure. Keeps `K` lines, skips `N/A`, sorts and dedups.
  - `read(ffprobe, path)`.
  - **Indexing** is a job of the existing background analysis worker (`src/analysis.rs`). It runs after media info and before thumbnails, one file at a time, and wakes at startup and after each finished scan. It pauses during playback like the other jobs. Its urgent queue (`prioritize`) is shared with thumbnails, so a file someone opens goes first.
- **Opening an unindexed file:** `stream::start` calls `state.analysis.prioritize` when a remux needs keyframes it doesn't have. The playback pause doesn't apply to a prioritized keyframe job: the person waiting needs it, and reading keyframes is a short ffprobe.

### 6. Timeline offset
`Session` gains `offset` (0 for direct and VOD, `start` for EVENT). The response adds `offset`. Subtitles are re-timed by `offset` instead of `start`: the cached track goes through `command::shift_vtt`, and other tracks through `webvtt_args`. The client computes position = `offset` + player time.

### 7. Client buffers
- **hls.js:** `maxBufferLength: 60`, `backBufferLength: 30`. Fragment loading allows 30 s to the first byte (a restart). `startPosition` is no longer forced to 0, so `EXT-X-START` applies.
- **react-native-video:** `bufferConfig` (min 30 s, max 60 s, back buffer 30 s) and `preferredForwardBufferDuration` 60.
- **Start position:** players start from `EXT-X-START`. The client keeps `seekTo` for direct play only.

## Risks / Trade-offs

- [Open-GOP HEVC sources (CRA keyframes) can glitch briefly at a segment start] → existing behaviour; segments still decode.
- [A slow NAS plus a 4K transcode can take longer than a player's fragment timeout during a restart] → hls.js waits 30 s; measure AVPlayer and ExoPlayer in task 8.
- [Disk: segments kept up to 30 min idle, about one file size per session] → only for active sessions; `max_transcodes` bounds the number.
- [A restart rewrites segments that already exist] → wasted work, but the content is identical. `temp_file` renames atomically.
- [Migration number] → 0034, after thumbnails (0029), the overview (0030), activity sharing (0031), match confidence (0032) and saved fixes (0033).
- [mpv on desktop ignores `EXT-X-START`] → the `add-desktop-mpv-player` change passes `start` to `mpv_load` for HLS too.

## Migration Plan

- **Rollout:** clients that still use `master.m3u8` keep working, since it is still served. VOD only applies to sessions started after the update.
- **Rollback:** returning the EVENT playlist (`boundaries = None` everywhere) restores today's behaviour. The `keyframes` column is harmless.
