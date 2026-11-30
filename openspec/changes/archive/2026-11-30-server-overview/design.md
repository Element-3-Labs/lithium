## Decisions
- **Probing:** probing runs in the analysis worker before thumbnails. ffprobe is quick, and it already caches into `media_files.probe`, which playback reuses. A new `media_files.probe_error` column stops retries of unreadable files; a changed file gets a new row, so it is retried.
- **Breakdowns are computed in SQL** with `json_extract` on `probe`, fresh on each request. Shortcut: no caching; add a short cache if large libraries make it slow.
- **Atmos:** ffprobe reports Atmos in the audio stream's `profile`. `AudioStream.profile` is optional, so earlier cached probes still load.
- **Plays:** a `plays` row holds the user, item, start, last update, last position, duration and seconds watched. `plays::advance(last, position, elapsed)` adds the forward movement, capped at the wall time since the last report plus 5 s. Seeking back adds nothing, and seeking ahead adds no more than the time that passed. Now playing is the plays updated in the last 60 s.
- **Disks:** `fs4::available_space`/`total_space` on each library folder, grouped by their (total, available) pair. That needs no platform-specific device ids, and two disks with identical numbers are not expected.
- **Charts:** no chart library. The bars are CSS, and the values are always printed as text.
