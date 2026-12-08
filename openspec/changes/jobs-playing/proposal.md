# Proposal

## Why
Server → Jobs can read "Running: Nothing is running." and, under Waiting, "Reading files and making previews — Starts after something playing · 23,717 items waiting". Nothing on the page says what is playing, so the server looks stuck. Media analysis waits for any playback on purpose: playback comes first, and that stays. The page only has to say who is playing what.

## What Changes
- **The jobs list says what plays.** `GET /api/v1/activity` (owners and admins) gains `playing`: each conversion session, and each file read directly in the last minute, with:
  - the person;
  - the title and its item id, for a link;
  - the device, when known (the signed-in device, or a Subsonic app's name);
  - how it plays: converting, direct stream, direct play, or reading the file;
  - the seconds since its last request.
- **The waiting job names it.** Media analysis waits "after Alex is done playing Heat", or "after 2 things stop playing". The reason is renewed at each playback check (every 5 s) while it waits. When and how long it waits don't change.
- **Server → Jobs gains "Playing now"** between Running and Waiting. It lists those entries, each title linked to its page, and says that background jobs wait while anything plays so playback never stutters. It is hidden when nothing plays.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `server-overview`: the analysis worker's wait says what it waits for, and the jobs list and page show what plays.

## Impact
- **Server:**
  - `analysis.rs`: recent reads keep who read which file, from which device;
  - `analysis::playing_now`, `analysis::behind`;
  - the playback session keeps its device;
  - `jobs.rs` (`JobList.playing`), `api/activity.rs`, `api/files.rs`, `subsonic/media.rs`.
- **Web:** `pages/server/[key]/jobs.tsx`, `lib/jobs.ts` (the line under each entry); regenerated API client.
- `StartsAfter` is unchanged: it never shows media analysis.
