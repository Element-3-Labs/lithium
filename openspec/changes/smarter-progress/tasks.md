## 1. Server
- [x] 1.1 Resume only past 5% and 2 minutes (movies, episodes, videos), live and offline
- [x] 1.2 Watched from the credits' start, else 90%
- [x] 1.3 Tests in `tests/it/playback.rs`, and existing tests moved past the bar

## 2. Website
- [x] 2.1 Discover page (A Home that's yours) and its catalog entry

## 3. E2E
- [x] 3.1 `apps/web/tests/e2e/home.mjs`: a few seconds leave no Continue watching; past the bar it's there; past its credits it's watched
- [x] 3.2 Scripts that started a resume with a few seconds use a longer position
