# Design

## Context
- **Each worker owns its queue and loop:**
  - `metadata::Agent` runs one loop over matching, then details, then artwork, with a "run again" flag;
  - `library::scan::Scanner` scans libraries;
  - `analysis`, `pictures` and `genres` each run their own passes;
  - `connections::Syncer`, `organize`, `playback::offline::Copies`, `acquire::torrents::Engine`, `monitor`, `availability` and `catalog` each run on their own.
- **Progress today:** counts come from the database (the `LibraryStats` fields, `GET /matches` counts) or from events (`metadata.progress`, `artwork.progress`…). The web turns counts into time left with `lib/progress.ts`.

## Goals / Non-Goals
- **Goal:** one place that knows every job's state, cheap enough to update on every item.
- **Goal:** controls that act on the existing queues, not a new scheduler.
- **Non-goal:** persisting job state, or reordering workers that already run in parallel.

## Decisions

### 1. An in-memory registry, reported to by the workers
`src/jobs.rs`: `Jobs` in `AppState`, a map from `JobId` to `JobState`:
- `{ name, worker, state, current, left, started_at, done, controls }`;
- a ring of finished runs (24 h);
- one `activity` event at most once a second.

Workers call `jobs.start(id, left)`, `jobs.step(id, current, left)`, `jobs.wait(id, behind)` and `jobs.finish(id, outcome)`. Time left is computed server-side with the same pace rule as `lib/progress.ts` (from the run's start), so every client agrees.

**Why not compute from the database on request:** a count can't tell what's running, waiting or behind what, and the agent's phases aren't visible in the tables.

### 2. Waiting is known by the worker that orders its jobs
- **The metadata agent** sets matching, details and artwork to `waiting` behind the phase that runs. When its "run again" flag is raised during details or artwork, those yield (already shipped in fab26d7) and matching shows as next.
- **Workers that run alone** are `running` or `idle`. Their jobs never wait behind another worker's, which matches how the server behaves.

### 3. Controls act on the queues
- **Cancel:** each job supplies a function that undoes its queue in SQL:
  - AI run: `pending` → `unmatched`;
  - wrong-matches: `match_check = 1` → `matched`, `match_check = 0`;
  - a library scan: stop at the next file;
  - a connection sync: a cancel flag checked between items.
- **Pause:** a flag checked before each item; the loop sleeps until resumed.
- **Run first:** the agent's phase order gets an override, read at each batch.
- Each job declares the controls it supports; others answer 400.

### 4. Web
- **`pages/server/[key]/activity.tsx`**, linked from the server sections. It loads `GET /activity` and follows `activity` events. Its rows use the existing settings card style; the controls are buttons, usable with a D-pad.
- **`components/StartsAfter.tsx`** reads the registry, through a small `useActivity()` store shared with the page, and renders "Starts after X (N left) · See activity". Matches, `LibraryStatus`, Offline and the Connections cards use it.

## Risks / Trade-offs
- **[Reporting overhead]** Workers report on every item. → In-memory updates, events throttled to one a second.
- **[A worker that forgets to report]** → The registry marks a job running with no update for 10 minutes as "stalled", visible on the page; tests cover each worker's start, step and finish.
- **[Cancel mid-write]** → Cancel only drops the queue; the current item always finishes.
- **[Restart]** The registry starts empty. → Workers re-report as they resume their queues from the database.

## Migration Plan
No schema change. Ship the server registry and API first; the page and the "starts after" lines follow. Rollback: older clients ignore the new endpoint and events.

## Open Questions
- Should the AI run's model calls show their cost (the "Spend" asked for AI models) on its Activity row? That depends on the AI-models spend work. If both land, the row can link to it.
