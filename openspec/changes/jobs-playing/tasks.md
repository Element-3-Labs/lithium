# Tasks

## 1. Server

- [ ] 1.1 Recent direct reads keep the person, file and device (`files::stream`, Subsonic `stream`); playback sessions keep their device. `busy()` is unchanged in effect. Verify: existing analysis and transcode tests.
- [ ] 1.2 `analysis::playing_now` (sessions, then reads not already listed) and `analysis::behind` (one vs several). Verify: unit test `behind_names_one_or_counts_several`.
- [ ] 1.3 The analysis worker renews its wait reason at each check; `Jobs::wait` sends no event when nothing changed.
- [ ] 1.4 `JobList.playing` on `GET /api/v1/activity` and the controls' answers. Verify: integration test `stats::jobs_name_what_plays`.

## 2. Web

- [ ] 2.1 Server → Jobs "Playing now" section, titles linked, hidden when nothing plays; API client regenerated. Verify: vitest `lib/jobs.test.ts`; e2e `apps/web/tests/e2e/jobs.mjs` in Chrome (a session starts, Playing now names it and the waiting job says so; the session ends and the section goes).
