## Why
People who run a server have no overview of it: opening a server goes straight to its libraries. They want a PlexDash-style homepage: what the collection holds, how big it is, its quality, and what people watch.

## What Changes
- A new **Overview** page opens first for each server. It shows:
  - totals by kind, total duration, size per library and free disk space;
  - recently added titles;
  - quality breakdowns: resolution, video codec and HDR, audio formats with Atmos, containers and bitrate;
  - now playing, plays and hours over the last 30 days, and the most watched titles and people;
  - genres, decades, and top actors and directors;
  - a "needs attention" list.
- The background analysis worker also reads every file's media info (ffprobe), so the breakdowns cover the whole collection. Unreadable files are recorded.
- Plays are recorded from progress reports in a new `plays` table, counting from now on.
- New admin-only endpoints: `GET /api/v1/stats` and `GET /api/v1/stats/activity`.

## Capabilities
### New Capabilities
- `server-overview`: collection and activity statistics for administrators, and the Overview page.

### Modified Capabilities
None.

## Impact
- **Server:**
  - new `src/api/stats.rs`;
  - `src/analysis.rs` (probe job), `src/api/playback.rs` (play recording), `src/media.rs` (audio profile);
  - migration `0030_overview.sql`;
  - new dependency `fs4` for disk space.
- **Web:** `pages/server/[key]/index.tsx`, `components/overview/*`, the `ServerLayout` pills.
