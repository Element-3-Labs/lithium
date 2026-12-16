## Why
Background jobs always run. They can be paused, but a restart starts them again. Someone who never uses
radios by sound, or whose computer is small, wants a job off for good. The Lithium Server app, where
people look after the server on its computer, doesn't show jobs at all.

Implements PRD W9 (tasks).

## What Changes
- Server → Jobs gets "Background work": five jobs to turn off for good (sonic analysis, intros and
  credits, measuring loudness, reading files, optimized versions), all on by default.
- Off stops the job at once, survives a restart, and keeps what it made. On again, it goes on from there.
- Optimized versions, and "Optimize" on a title, say when the job is off.
- The Lithium Server app gets a Jobs tab: the same list and the same switches.

## Capabilities

### New Capabilities
- `job-switches`: turning background jobs off for good, from the web UI and the server app.

### Modified Capabilities
- none in `openspec/specs/`.

## Non-goals
- Pictures, genres and linked posters can't be turned off.
- Schedules for jobs.

## Impact
- Server: `jobs.rs`, the five passes, `api/activity.rs` (`/settings/jobs`), `api/manager.rs`.
- Web: `components/JobsView.tsx` (shared), the Jobs and Optimized versions pages, `server-app/Jobs.tsx`.
- `apps/server-app`: the requests its window may send.
- Website: the Jobs entry and the server feature page. E2e: `jobs.mjs`, `server-app-jobs.mjs`.
