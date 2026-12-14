## 1. Seek frames

- [x] 1.1 Server: `GET /files/{id}/frame?t=`, keyframe only, no storage, 2 at once, killed with the request; `tests/it/frames.rs`
- [x] 1.2 API client regenerated
- [x] 1.3 Core: `framePath`, `FRAME_STEP`, `FRAME_SETTLE_MS` (+ tests)
- [x] 1.4 Web scrubber: the frame over the time, settled, last one kept; none for a copy or audio
- [x] 1.5 Apple TV scrubber: the same
- [x] 1.6 e2e: `tests/e2e/player.mjs` (hover shows a 320 px frame on the 10 s grid; a sweep asks for at most two)
