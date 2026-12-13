## 1. Server
- [x] 1.1 Migration `subtitle_timing(file_id, track, offset_ms, speed, source, updated_at)`; downloaded subtitle rows take theirs along when removed
- [x] 1.2 `shift_vtt(vtt, start, offset, speed)` in `playback/command.rs`, unit-tested; the `.vtt` route retimes external and embedded tracks with the stored timing
- [x] 1.3 `GET`/`PUT`/`DELETE /playback/{session}/subtitles/{name}/timing` (own sessions of library files only)
- [x] 1.4 `subtitles/sync.rs`: speech and cue curves, two short windows, correlation, speed candidates; unit tests (known offset, other speed, no match, speech detection)
- [x] 1.5 `POST /playback/{session}/subtitles/{name}/sync` (`again` to redo); one at a time; a sync without a match stored as `unmatched`
- [x] 1.6 Integration test in `tests/it/subtitles.rs`: a film with speech where its subtitle (shifted 2.4 s) says is synced within 0.1 s, shared with a later session, set by hand, reset

## 2. Players
- [x] 2.1 Web: "Subtitle timing" in the player settings (−0.1 / +0.1, value and source, Sync to voices, Reset); the track reloads with the new timing; choosing an unsynced subtitle file syncs it with the top-right notice
- [x] 2.2 Apple TV: the same in its settings panel and the same notice; the cues are fetched again after a change
- [x] 2.3 API client regenerated

## 3. Checks
- [x] 3.1 e2e `tests/e2e/subtitle-timing.mjs`: the notice and the sync of a shifted subtitle when chosen, nudge later ×5 and see the cue move, replay and see it kept (no new sync), Reset
- [ ] 3.2 Apple TV step in `tests/e2e/appletv.mjs` (needs the tvOS simulator through Appium, not available on this Mac)
- [x] 3.3 Site docs: the player page says how to fix subtitle timing
