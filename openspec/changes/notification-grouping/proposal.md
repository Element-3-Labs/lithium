## Why
A show downloaded in several parts sent one notice per part: "Mystery Lane" in Kids made "1 new in Kids", "1 new in Kids", "26 new episodes" and "Now available" on the server's Telegram channel. One is enough.

## What Changes
- New titles are told once nothing new has come into their library for 10 minutes, after 6 hours at most, and still once their details are in (or after 30 minutes).
- The episodes of a show or season told as new are part of its line, not a separate "N new episodes".
- On the server's channels, "Now available" isn't sent for a title its new-titles notice will announce. The person who asked still gets "Request available".

## Impact
- `crates/lithium-server/src/notify/sources.rs`, migration `0111_new_titles_quiet.sql`; test servers only: `LITHIUM_NOTIFY_QUIET_SECS`.
- Website: the notifications guide and the catalog's "Notifications with posters".
- E2E: `apps/web/tests/e2e/new-titles.mjs`.
